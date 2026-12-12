import { t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog } from "./Dialog"
import { DescriptorField, Field, Switch } from "./Fields"
import { LoadingRows } from "./States"
import { SchedulePicker, defaultTimezone } from "./SchedulePicker"
import { CloseIcon, PlusIcon } from "../icons"
import type { CreateTaskInput, FieldDescriptor, ScheduleType, ScriptDescriptor, SecretMeta, Task, Notify } from "../types"
import {
  asString,
  fieldsDefaults,
  normalizeParams,
  parseParamsJson,
  scriptCredentials,
  scriptFields
} from "../utils"

interface FormState {
  name: string
  scriptId: string
  targetValue: string
  targetKeyword: string
  cron: string
  scheduleType: ScheduleType
  runAt: string | null
  timezone: string
  timeoutMs: string
  retries: string
  enabled: boolean
  secretId: string
}

interface Pair {
  key: string
  value: string
}

const NEW_SECRET = "__new__"

function emptyForm(descriptor: ScriptDescriptor | undefined): FormState {
  return {
    name: "",
    scriptId: descriptor?.id ?? "",
    targetValue: "",
    targetKeyword: "",
    cron: "0 9 * * *",
    scheduleType: "cron",
    runAt: null,
    timezone: defaultTimezone(),
    timeoutMs: "60000",
    retries: "0",
    enabled: true,
    secretId: ""
  }
}

function fromTask(task: Task): FormState {
  return {
    name: task.name,
    scriptId: task.scriptId,
    targetValue: task.targetValue ?? "",
    targetKeyword: task.targetKeyword ?? "",
    cron: task.cron,
    scheduleType: task.scheduleType ?? "cron",
    runAt: task.runAt ?? null,
    timezone: task.timezone,
    timeoutMs: String(task.timeoutMs),
    retries: String(task.retries),
    enabled: task.enabled,
    secretId: task.secretId ?? ""
  }
}

function defaultPairs(descriptor: ScriptDescriptor | undefined): Pair[] {
  const credentials = scriptCredentials(descriptor)
  if (credentials.length === 0) return [{ key: "", value: "" }]
  return credentials.map((field) => ({ key: field.key, value: "" }))
}

export function TaskForm({
  id,
  onDone,
  onCancel,
  notify
}: {
  id?: string
  onDone: () => void
  onCancel: () => void
  notify: Notify
}) {
  const [scripts, setScripts] = useState<ScriptDescriptor[]>([])
  const [secrets, setSecrets] = useState<SecretMeta[]>([])
  const [form, setForm] = useState<FormState>(() => emptyForm(undefined))
  const [params, setParams] = useState<Record<string, unknown>>({})
  const [pairs, setPairs] = useState<Pair[]>([{ key: "", value: "" }])
  const [secretName, setSecretName] = useState("")
  const [jsonMode, setJsonMode] = useState(false)
  const [jsonText, setJsonText] = useState("{}")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.listScripts(), api.secrets(), id ? api.task(id) : Promise.resolve(null)])
      .then(([scriptList, secretList, task]) => {
        if (!active) return
        setScripts(scriptList)
        setSecrets(secretList)
        const selected = scriptList.find((script) => script.id === (task?.scriptId ?? scriptList[0]?.id))
        if (task) {
          setForm(fromTask(task))
          setParams({ ...task.params })
          setSecretName("")
        } else {
          setForm(emptyForm(scriptList[0]))
          setParams(fieldsDefaults(scriptFields(scriptList[0])))
        }
        setPairs(defaultPairs(selected))
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  const descriptor = scripts.find((script) => script.id === form.scriptId)
  const paramFields: FieldDescriptor[] = scriptFields(descriptor)
  const secretOptions = secrets.map((secret) => ({ id: secret.id, name: secret.name }))

  const changeScript = (scriptId: string) => {
    const next = scripts.find((script) => script.id === scriptId)
    setForm((current) => ({ ...current, scriptId }))
    setParams(fieldsDefaults(scriptFields(next)))
    setPairs(defaultPairs(next))
  }

  const toggleJson = (enabled: boolean) => {
    if (enabled) {
      setJsonText(JSON.stringify(params, null, 2))
      setJsonMode(true)
      setError("")
      return
    }
    try {
      setParams(parseParamsJson(jsonText))
      setJsonMode(false)
      setError("")
    } catch {
      setError(t("参数 JSON 格式无效，请修正后再返回表单"))
    }
  }

  const currentParams = (): Record<string, unknown> | null => {
    if (jsonMode) {
      try {
        return parseParamsJson(jsonText)
      } catch {
        setError(t("参数 JSON 格式无效，请修正后保存"))
        return null
      }
    }
    return normalizeParams(paramFields, params)
  }

  const save = async () => {
    if (!form.name.trim()) {
      setError(t("请填写名称后保存"))
      return
    }
    if (form.scheduleType === "once" ? !form.runAt : !form.cron.trim()) {
      setError(form.scheduleType === "once" ? t("请选择执行时间后保存") : t("请填写运行时间后保存"))
      return
    }
    if (!form.scriptId) {
      setError(t("请选择脚本后保存"))
      return
    }
    const normalized = currentParams()
    if (!normalized) return
    setSaving(true)
    setError("")
    try {
      let secretId: string | null = null
      if (form.secretId === NEW_SECRET) {
        const values: Record<string, string> = {}
        for (const pair of pairs) {
          const key = pair.key.trim()
          if (key) values[key] = pair.value
        }
        if (Object.keys(values).length === 0) {
          setError(t("请填写密钥字段名后保存"))
          return
        }
        const created = await api.createSecret({
          name: secretName.trim() || t("{name} 密钥", { name: form.name.trim() }),
          values
        })
        secretId = created.id
      } else {
        secretId = form.secretId || null
      }

      const timeout = Number(form.timeoutMs)
      const retries = Number(form.retries)
      const input: CreateTaskInput = {
        name: form.name.trim(),
        scriptId: form.scriptId,
        cron: form.scheduleType === "once" ? "" : form.cron.trim(),
        scheduleType: form.scheduleType,
        runAt: form.scheduleType === "once" ? form.runAt : null,
        timezone: form.timezone.trim() || defaultTimezone(),
        enabled: form.enabled,
        secretId,
        params: normalized,
        ...(form.targetValue.trim() ? { targetValue: form.targetValue.trim() } : {}),
        ...(form.targetKeyword.trim() ? { targetKeyword: form.targetKeyword.trim() } : {}),
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 60000,
        retries: Number.isFinite(retries) && retries >= 0 ? retries : 0,
        ...(descriptor ? { mode: descriptor.mode } : {})
      }

      if (id) await api.updateTask(id, input)
      else await api.createTask(input)
      notify(t("已保存"))
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!id) return
    try {
      await api.deleteTask(id)
      notify(t("已删除"))
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
      setConfirmOpen(false)
    }
  }

  if (loading) return <LoadingRows count={6} columns={[1]} />

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <section className="form-section">
        <h2 className="section-title">{t("基本信息")}</h2>
        <div className="form-grid">
          <Field label={t("名称")}>
            <input
              className="input"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field label={t("脚本")}>
            <select
              className="select"
              value={form.scriptId}
              onChange={(event) => changeScript(event.target.value)}
            >
              <option value="">—</option>
              {scripts.map((script) => (
                <option key={script.id} value={script.id}>
                  {script.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("实现后的目标值")} help={t("例如 $5 或 2500000 额度。")}>
            <input
              className="input"
              value={form.targetValue}
              placeholder="$5"
              onChange={(event) => setForm({ ...form, targetValue: event.target.value })}
            />
          </Field>
          <Field label={t("证据关键词")} help={t("实际结果包含该词时才算达成，例如 Check-in successful。")}>
            <input
              className="input"
              value={form.targetKeyword}
              placeholder="Check-in successful"
              onChange={(event) => setForm({ ...form, targetKeyword: event.target.value })}
            />
          </Field>
          <div className="field field--wide">
            <span className="field-label">{t("运行计划")}</span>
            <SchedulePicker
              cron={form.cron}
              timezone={form.timezone}
              scheduleType={form.scheduleType}
              runAt={form.runAt}
              onChange={(value) => setForm({ ...form, cron: value })}
              onTimezoneChange={(value) => setForm({ ...form, timezone: value })}
              onScheduleTypeChange={(value) => setForm({ ...form, scheduleType: value })}
              onRunAtChange={(value) => setForm({ ...form, runAt: value })}
            />
          </div>
          <Field label={t("超时 ms")}>
            <input
              className="input"
              type="number"
              min={0}
              value={form.timeoutMs}
              onChange={(event) => setForm({ ...form, timeoutMs: event.target.value })}
            />
          </Field>
          <Field label={t("重试")}>
            <input
              className="input"
              type="number"
              min={0}
              value={form.retries}
              onChange={(event) => setForm({ ...form, retries: event.target.value })}
            />
          </Field>
          <Field label={t("关联密钥")}>
            <select
              className="select"
              value={form.secretId}
              onChange={(event) => {
                const secretId = event.target.value
                setForm({ ...form, secretId })
                if (secretId === NEW_SECRET) setPairs(defaultPairs(descriptor))
              }}
            >
              <option value="">{t("不关联")}</option>
              {secrets.map((secret) => (
                <option key={secret.id} value={secret.id}>
                  {secret.name}
                </option>
              ))}
              <option value={NEW_SECRET}>{t("新建密钥")}</option>
            </select>
          </Field>
          <Switch label={t("启用")} checked={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} />
        </div>
      </section>

      {paramFields.length > 0 || jsonMode ? (
        <section className="form-section">
          <div className="section-head">
            <h2 className="section-title">{t("参数")}</h2>
            <button className="btn btn-text" type="button" onClick={() => toggleJson(!jsonMode)}>
              {jsonMode ? t("使用表单") : t("高级 JSON")}
            </button>
          </div>
          {jsonMode ? (
            <label className="field">
              <span className="field-label">{t("参数 JSON")}</span>
              <textarea
                className="textarea mono"
                value={jsonText}
                onChange={(event) => setJsonText(event.target.value)}
              />
            </label>
          ) : (
            <div className="form-grid">
              {paramFields.map((field) => (
                <DescriptorField
                  key={field.key}
                  field={field}
                  value={params[field.key]}
                  secretOptions={field.type === "password" ? secretOptions : undefined}
                  onSecretChange={field.type === "password" ? (secretId) => setForm({ ...form, secretId }) : undefined}
                  onChange={(value) => setParams({ ...params, [field.key]: value })}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {form.secretId === NEW_SECRET ? (
        <section className="form-section">
          <h2 className="section-title">{t("新建密钥")}</h2>
          <Field label={t("密钥名称")}>
            <input
              className="input"
              value={secretName}
              onChange={(event) => setSecretName(event.target.value)}
            />
          </Field>
          <div className="form-grid form-grid--pairs">
            {pairs.map((pair, index) => (
              <div className="pair" key={index}>
                <input
                  className="input"
                  aria-label={t("字段名")}
                  value={pair.key}
                  onChange={(event) =>
                    setPairs(pairs.map((item, i) => (i === index ? { ...item, key: event.target.value } : item)))
                  }
                />
                <input
                  className="input"
                  type="password"
                  aria-label={t("值")}
                  autoComplete="off"
                  value={pair.value}
                  onChange={(event) =>
                    setPairs(pairs.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))
                  }
                />
                <button
                  className="btn btn-icon"
                  type="button"
                  aria-label={t("移除字段")}
                  onClick={() => setPairs(pairs.filter((_, i) => i !== index))}
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
          </div>
          <button
            className="btn btn-text"
            type="button"
            onClick={() => setPairs([...pairs, { key: "", value: "" }])}
          >
            <PlusIcon />
            {t("添加字段")}</button>
        </section>
      ) : null}

      <div className="form-actions">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {t("保存")}</button>
        <button className="btn btn-text" type="button" onClick={onCancel}>
          {t("取消")}</button>
        {id ? (
          <button
            className="btn btn-text btn-danger push-right"
            type="button"
            onClick={() => setConfirmOpen(true)}
          >
            {t("删除")}</button>
        ) : null}
      </div>

      {confirmOpen ? (
        <ConfirmDialog
          title={t("删除任务")}
          description={t("删除后无法恢复，请确认继续。")}
          confirmLabel={t("删除")}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmOpen(false)}
        />
      ) : null}
    </form>
  )
}
