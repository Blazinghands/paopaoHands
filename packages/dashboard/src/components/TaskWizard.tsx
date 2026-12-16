import { listText, t } from "../i18n"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Modal } from "./Dialog"
import { DescriptorField, Field, SearchField, Switch } from "./Fields"
import { PromptDialog } from "./PromptDialog"
import type { PromptSuggestion } from "./PromptDialog"
import { RetryPolicy } from "./RetryPolicy"
import { ScenarioPicker } from "./ScenarioPicker"
import { SchedulePicker } from "./SchedulePicker"
import { LoadingRows } from "./States"
import { SecretForm } from "./SecretForm"
import { ChevronRightIcon, CloseIcon, FileIcon, PlusIcon, SparkIcon, TrashIcon } from "../icons"
import { parseGenerationOutput } from "../scriptSpec"
import type { ParsedScript } from "../scriptSpec"
import { scenarioByValue } from "../scenarios"
import type {
  FieldDescriptor,
  Notify,
  NotifyPolicy,
  ScheduleType,
  ScriptDescriptor,
  SecretMeta,
  Task
} from "../types"
import {
  fieldsDefaults,
  normalizeParams,
  parseParamsJson,
  safeScriptId,
  scriptCredentials,
  scriptFields
} from "../utils"
import type { LogSource } from "./LogDrawer"
import { useDraggable } from "./useDraggable"
import { useOverlay } from "./useOverlay"

type Step = 1 | 2
type StepOneView = "scenario" | "library" | "paste"

export interface WizardRequest {
  id?: string
  initialScriptId?: string
  initialStep?: Step
  initialTab?: "library" | "prompt" | "paste"
}


function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}


export function TaskWizard({
  request,
  onClose,
  onDone,
  notify,
  onOpenLog,
  live = false
}: {
  request: WizardRequest
  onClose: () => void
  onDone: () => void
  notify: Notify
  onOpenLog: (source: LogSource) => void
  live?: boolean
}) {
  const [scripts, setScripts] = useState<ScriptDescriptor[]>([])
  const [secrets, setSecrets] = useState<SecretMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const [step, setStep] = useState<Step>(request.initialStep ?? (request.id ? 2 : 1))
  const [view, setView] = useState<StepOneView>(request.initialTab === "library" ? "library" : request.initialTab === "paste" ? "paste" : "scenario")
  const [scenario, setScenario] = useState("checkin")
  const [chosenScriptId, setChosenScriptId] = useState(request.initialScriptId ?? "")
  const [scriptSearch, setScriptSearch] = useState("")
  const [promptOpen, setPromptOpen] = useState(false)

  const [pasteText, setPasteText] = useState("")
  const [parsed, setParsed] = useState<ParsedScript | null>(null)
  const [parsing, setParsing] = useState(false)

  const [params, setParams] = useState<Record<string, unknown>>({})
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonText, setJsonText] = useState("{}")
  const [secretId, setSecretId] = useState("")
  const [credentialMode, setCredentialMode] = useState<"existing" | "new">("existing")
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({})
  const [secretModal, setSecretModal] = useState(false)
  const [trialBusy, setTrialBusy] = useState(false)

  const [taskName, setTaskName] = useState("")
  const [targetValue, setTargetValue] = useState("")
  const [targetKeyword, setTargetKeyword] = useState("")
  const [cron, setCron] = useState("0 9 * * *")
  const [scheduleType, setScheduleType] = useState<ScheduleType>("cron")
  const [runAt, setRunAt] = useState<string | null>(null)
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [timeoutMs, setTimeoutMs] = useState("60000")
  const [retries, setRetries] = useState("2")
  const [retryDelayMs, setRetryDelayMs] = useState("60000")
  const [enabled, setEnabled] = useState(true)
  const [notifyPolicy, setNotifyPolicy] = useState<NotifyPolicy>("always")
  const [saving, setSaving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([
      api.listScripts(),
      api.secrets(),
      request.id ? api.task(request.id) : Promise.resolve(null)
    ])
      .then(([scriptList, secretList, task]) => {
        if (!active) return
        setScripts(scriptList)
        setSecrets(secretList)
        if (task) {
          applyTask(task, scriptList)
        } else if (request.initialScriptId) {
          const script = scriptList.find((item) => item.id === request.initialScriptId)
          setParams(fieldsDefaults(scriptFields(script)))
          if (script) {
            setTaskName(t("{name} 任务", { name: script.name }))
            setSecretId(matchSecret(script, secretList))
          }
          setStep(request.initialStep ?? 2)
        }
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request.id, request.initialScriptId, request.initialStep])

  const applyTask = (task: Task, scriptList: ScriptDescriptor[]) => {
    setChosenScriptId(task.scriptId)
    setParams({ ...task.params })
    setJsonText(JSON.stringify(task.params ?? {}, null, 2))
    setSecretId(task.secretId ?? "")
    setTaskName(task.name)
    setTargetValue(task.targetValue ?? "")
    setTargetKeyword(task.targetKeyword ?? "")
    setCron(task.cron)
    setScheduleType(task.scheduleType ?? "cron")
    setRunAt(task.runAt ?? null)
    setTimezone(task.timezone)
    setTimeoutMs(String(task.timeoutMs))
    setRetries(String(task.retries))
    setRetryDelayMs(String(task.retryDelayMs ?? 60000))
    setEnabled(task.enabled)
    setNotifyPolicy(task.notify ?? "always")
    setStep(2)
    if (!scriptList.find((script) => script.id === task.scriptId)) {
      setError(t("该任务使用的脚本已不存在，请更换脚本后保存"))
    }
  }

  const descriptor = scripts.find((script) => script.id === chosenScriptId)
  const paramFields: FieldDescriptor[] = scriptFields(descriptor)
  const credentialFields = scriptCredentials(descriptor)
  const secretOptions = secrets.map((secret) => ({ id: secret.id, name: secret.name }))

  const pastedCredentials = parsed?.credentials ?? []

  /** 优先自动选中字段完全匹配的登录信息，少让用户做一次选择。 */
  const matchSecret = (script: ScriptDescriptor, list: SecretMeta[]) => {
    const keys = script.credentials.map((field) => field.key)
    if (!keys.length) return ""
    const candidates = list.filter((secret) => keys.every((key) => secret.keys.includes(key)))
    if (candidates.length === 1) return candidates[0]?.id ?? ""
    if (candidates.length > 1) {
      const named = candidates.find((secret) => secret.name.includes(script.name.slice(0, 2)))
      return named?.id ?? ""
    }
    return ""
  }

  const chooseScript = (script: ScriptDescriptor) => {
    const previousDefault = descriptor ? t("{name} 任务", { name: descriptor.name }) : ""
    setChosenScriptId(script.id)
    setParams(fieldsDefaults(scriptFields(script)))
    setJsonText("{}")
    setJsonOpen(false)
    const matched = matchSecret(script, secrets)
    setSecretId((current) => current || matched)
    setCredentialMode(matched ? "existing" : "new")
    setCredentialValues({})
    setTaskName((current) => (!current.trim() || current === previousDefault ? t("{name} 任务", { name: script.name }) : current))
    setError("")
    setStep(2)
  }

  const parsePaste = () => {
    setError("")
    try {
      const next = parseGenerationOutput(pasteText)
      setParsed(next)
      notify(t("已识别到脚本，确认信息后继续"))
    } catch (cause) {
      setParsed(null)
      setError(errorMessage(cause))
    }
  }

  const adoptParsed = async () => {
    if (!parsed) {
      parsePaste()
      return
    }
    setSaving(true)
    setError("")
    try {
      const result = await api.createScript({
        name: parsed.name,
        scriptId: safeScriptId(parsed.name),
        mode: parsed.mode,
        code: parsed.code,
        description: parsed.description,
        summary: parsed.summary,
        params: parsed.params,
        credentials: parsed.credentials
      })
      setScripts((current) => [...current.filter((item) => item.id !== result.descriptor.id), result.descriptor])
      setChosenScriptId(result.descriptor.id)
      const defaults = { ...fieldsDefaults(scriptFields(result.descriptor)), ...(parsed.taskParams ?? {}) }
      setParams(defaults)
      setTaskName(parsed.taskName || t("{name} 任务", { name: parsed.name }))
      setTargetValue((current) => current || parsed.targetValue || "")
      setTargetKeyword((current) => current || parsed.targetKeyword || "")
      const matched = matchSecret(result.descriptor, secrets)
      setSecretId(matched)
      setCredentialMode(matched ? "existing" : "new")
      setCredentialValues({})
      setStep(2)
      notify(t("脚本已创建，登录信息可以在下一步直接填写"))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const collectParams = (): Record<string, unknown> | null => {
    if (jsonOpen) {
      try {
        return parseParamsJson(jsonText)
      } catch {
        setError(t("参数 JSON 格式无效，请修正后继续"))
        return null
      }
    }
    const missing = paramFields.filter((field) => field.required && String(params[field.key] ?? "").trim() === "")
    if (missing.length > 0) {
      setError(t("请填写必填参数：{fields}", { fields: listText(missing.map((field) => field.label)) }))
      return null
    }
    return normalizeParams(paramFields, params)
  }

  /** 把当前表单里填的登录信息保存成登录信息；已经有登录信息时直接复用。 */
  const ensureSecret = async (name: string): Promise<string> => {
    if (secretId) return secretId
    const filled: Record<string, string> = {}
    for (const field of credentialFields) {
      const value = String(credentialValues[field.key] ?? "").trim()
      if (value) filled[field.key] = value
    }
    if (Object.keys(filled).length === 0) return ""
    const secret = await api.createSecret({ name: t("{name} · 登录信息", { name }), values: filled })
    setSecrets((current) => [...current.filter((item) => item.id !== secret.id), secret])
    setSecretId(secret.id)
    setCredentialMode("existing")
    return secret.id
  }

  const trial = async () => {
    if (!chosenScriptId) {
      setError(t("请先选择脚本"))
      return
    }
    const values = collectParams()
    if (!values) return
    setTrialBusy(true)
    setError("")
    try {
      const activeSecret = await ensureSecret(taskName.trim() || descriptor?.name || t("任务"))
      const result = await api.trialScript(chosenScriptId, {
        params: values,
        ...(activeSecret ? { secretId: activeSecret } : {}),
        ...(targetValue.trim() ? { targetValue: targetValue.trim() } : {}),
        ...(targetKeyword.trim() ? { targetKeyword: targetKeyword.trim() } : {})
      })
      onOpenLog({ trial: result, title: t("试运行结果") })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setTrialBusy(false)
    }
  }

  const save = async (intent: "draft" | "enabled" | "run") => {
    if (!chosenScriptId) {
      setError(t("请先选择脚本"))
      return
    }
    const values = collectParams()
    if (!values) return
    const name = taskName.trim() || t("{name} 任务", { name: descriptor?.name ?? t("任务") })
    if (scheduleType === "once" ? !runAt : !cron.trim()) {
      setError(scheduleType === "once" ? t("请设置执行时间") : t("请设置运行时间"))
      return
    }
    if (!secretId && credentialFields.length > 0) {
      const missing = credentialFields.filter((field) => field.required && !String(credentialValues[field.key] ?? "").trim())
      if (missing.length > 0) {
        setError(t("请填写登录信息：{fields}", { fields: listText(missing.map((field) => field.label)) }))
        return
      }
    }
    setSaving(true)
    setError("")
    try {
      const activeSecretId: string = await ensureSecret(name)
      const timeout = Number(timeoutMs)
      const retryCount = Number(retries)
      const retryDelay = Number(retryDelayMs)
      const input = {
        name,
        scriptId: chosenScriptId,
        mode: descriptor?.mode ?? "http",
        cron: scheduleType === "once" ? "" : cron.trim(),
        scheduleType,
        runAt: scheduleType === "once" ? runAt : null,
        timezone: timezone.trim() || defaultTimezone(),
        enabled: intent !== "draft",
        secretId: activeSecretId || null,
        params: values,
        ...(targetValue.trim() ? { targetValue: targetValue.trim() } : {}),
        ...(targetKeyword.trim() ? { targetKeyword: targetKeyword.trim() } : {}),
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 60000,
        retries: Number.isFinite(retryCount) && retryCount >= 0 ? retryCount : 0,
        retryDelayMs: Number.isFinite(retryDelay) && retryDelay >= 0 ? retryDelay : 60000,
        notify: notifyPolicy
      }
      const task = request.id
        ? await api.updateTask(request.id, input)
        : await api.createTask(input)
      if (intent === "run") {
        const trigger = await api.runTask(task.id)
        onOpenLog({ runId: trigger.runId, title: task.name })
      }
      notify(intent === "draft" ? t("已保存为草稿") : intent === "run" ? t("已保存并加入运行队列") : t("已保存并启用"))
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!request.id) return
    try {
      await api.deleteTask(request.id)
      notify(t("已删除"))
      setDeleteOpen(false)
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
      setDeleteOpen(false)
    }
  }

  const { surfaceRef, onOverlayClick, onSurfaceKeyDown } = useOverlay<HTMLDivElement>(onClose)
  const drag = useDraggable(surfaceRef)

  const library = scripts.filter((script) => {
    const query = scriptSearch.trim().toLowerCase()
    if (!query) return true
    return (
      script.name.toLowerCase().includes(query) ||
      script.summary.toLowerCase().includes(query) ||
      scriptFields(script).some((field) => field.key.toLowerCase().includes(query))
    )
  })

  const keywords = scenarioByValue(scenario).keywords.map((keyword) => keyword.toLowerCase())
  const matchingScripts = scripts.filter((script) => {
    const hay = `${script.name} ${script.summary}`.toLowerCase()
    return keywords.some((keyword) => hay.includes(keyword))
  })

  const stepLabel = [t("选择场景"), t("任务设置")]

  return createPortal(
    <div
      className="wizard-overlay"
      onClick={(event) => {
        if (!drag.suppressClick.current) onOverlayClick(event)
      }}
    >
      <div
        className="wizard-surface"
        role="dialog"
        aria-modal="true"
        aria-label={request.id ? t("编辑任务") : t("新建任务")}
        ref={surfaceRef}
        style={drag.style}
        onKeyDown={onSurfaceKeyDown}
      >
      <div className={"wizard-head is-draggable" + (drag.dragging ? " is-dragging" : "")} {...drag.headProps}>
        <div className="wizard-heading">
          <h2 className="dialog-title">{request.id ? t("编辑任务") : t("新建任务")}</h2>
          <p className="field-help">{t("先选要完成的场景，再确认任务内容和运行时间。两步完成。")}</p>
        </div>
        <button className="btn btn-icon" type="button" aria-label={t("关闭")} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <ol className="wizard-steps" aria-label={t("新建任务步骤")}>
        {stepLabel.map((label, index) => {
          const value = (index + 1) as Step
          return (
            <li key={label} className={value === step ? "is-active" : value < step ? "is-done" : ""}>
              <span className="step-index">{value}</span>
              <span>{label}</span>
              {value < step ? <ChevronRightIcon className="step-arrow" /> : null}
            </li>
          )
        })}
      </ol>

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {loading ? (
        <div className="wizard-body"><LoadingRows count={6} columns={[1]} /></div>
      ) : null}

      {!loading && step === 1 ? (
        <div className="wizard-body" key="step-1">
          {view === "scenario" ? (
            <>
              <div className="wizard-intro">
                <h3 className="section-title">{t("这个任务要做什么？")}</h3>
                <p className="section-note">{t("按「做动作」还是「只查看」来选，后面只需要回答几个简单问题。")}</p>
              </div>
              <ScenarioPicker
                value={scenario}
                onChange={(value) => { setScenario(value); setError("") }}
              />

              <div className="wizard-source">
                <div className="wizard-source-head">
                  <span className="wizard-source-icon" aria-hidden="true"><SparkIcon /></span>
                  <div>
                    <h4>{t("选好场景后，用哪种方式生成脚本？")}</h4>
                    <p>{t("已有脚本就复用；没有就让 AI 按上面的场景生成。")}</p>
                  </div>
                </div>
                <div className="wizard-source-grid">
                  <div className="source-card source-card--library">
                    <div className="source-card-title">
                      <span className="source-card-icon" aria-hidden="true"><FileIcon /></span>
                      <strong>{t("用现成的脚本")}</strong>
                    </div>
                    <p>
                      {matchingScripts.length > 0
                        ? t("脚本库里有 {count} 个和这个场景相关的脚本，可以直接使用。", { count: matchingScripts.length })
                        : t("脚本库里暂时没有匹配的脚本，也可以浏览全部脚本。")}
                    </p>
                    <button className="btn btn-secondary" type="button" onClick={() => setView("library")}>{t("从脚本库选择")}</button>
                  </div>
                  <div className="source-card is-recommended">
                    <div className="source-card-title">
                      <span className="source-card-icon" aria-hidden="true"><SparkIcon /></span>
                      <strong>{t("让 AI 按这个场景生成")}</strong>
                      <span className="source-tag">{t("推荐")}</span>
                    </div>
                    <p>{t("回答 4 个简单问题，复制提示词发给 AI，再把 AI 的回复粘贴回来即可。")}</p>
                    <button className="btn btn-primary" type="button" onClick={() => setPromptOpen(true)}><SparkIcon />{t("生成提示词")}</button>
                  </div>
                </div>

                <div className="wizard-paste-row">
                  <span className="wizard-paste-divider" aria-hidden="true" />
                  <button className="btn btn-text wizard-paste-link" type="button" onClick={() => setView("paste")}>
                    {t("已经有 AI 返回的内容？直接粘贴识别")}</button>
                  <span className="wizard-paste-divider" aria-hidden="true" />
                </div>
              </div>
            </>
          ) : null}

          {view === "library" ? (
            <>
              <div className="wizard-subhead">
                <div>
                  <h3 className="section-title">{t("从脚本库选择")}</h3>
                  <p className="section-note">{t("脚本描述了一次自动化动作，选中后填写必要信息即可。")}</p>
                </div>
                <button className="btn btn-text" type="button" onClick={() => { setView("scenario"); setError("") }}>{t("返回场景选择")}</button>
              </div>
              <SearchField value={scriptSearch} onChange={setScriptSearch} placeholder={t("搜索脚本或参数")} />
              {library.length === 0 ? (
                <div className="state-line state-empty">
                  <span>{scripts.length === 0 ? t("脚本库为空") : t("没有匹配的脚本")}</span>
                  <button className="btn btn-secondary" type="button" onClick={() => setView("paste")}>{t("粘贴 AI 返回内容")}</button>
                </div>
              ) : (
                <div className="script-pick-list">
                  {library.map((script) => {
                    const fields = scriptFields(script)
                    const creds = scriptCredentials(script)
                    return (
                      <div className="script-pick" key={script.id}>
                        <div className="script-pick-main">
                          <strong>{script.name}</strong>
                          <span className="cell-sub">{script.summary || t("暂无描述")}</span>
                          <div className="chip-row">
                            <span className="chip">{script.mode === "browser" ? t("浏览器") : "HTTP"}</span>
                            {fields.length > 0 ? <span className="chip">{fields.length} {t("个运行参数")}</span> : null}
                            {creds.length > 0 ? <span className="chip">{t("需要 {count} 项登录信息", { count: creds.length })}</span> : null}
                          </div>
                        </div>
                        <button className="btn btn-secondary" type="button" onClick={() => chooseScript(script)}>{t("使用")}</button>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          ) : null}

          {view === "paste" ? (
            <>
              <div className="wizard-subhead">
                <div>
                  <h3 className="section-title">{t("粘贴 AI 返回的内容")}</h3>
                  <p className="section-note">{t("整段粘贴即可。面板会识别脚本名称、运行方式、参数和需要的登录信息。")}</p>
                </div>
                <button className="btn btn-text" type="button" onClick={() => { setView("scenario"); setParsed(null); setError("") }}>{t("返回场景选择")}</button>
              </div>
              <Field
                label={t("AI 返回内容")}
                required
                help={t("包含两段：PAOPAO_META_V1 配置段和 PAOPAO_CODE_V1 代码段；只返回代码也能识别。")}
              >
                <textarea
                  className="textarea mono paste-input"
                  value={pasteText}
                  placeholder={t("把 AI 的完整回复粘贴到这里…")}
                  onChange={(event) => { setPasteText(event.target.value); setParsed(null); setError("") }}
                />
              </Field>
              <div className="form-actions">
                <button className="btn btn-secondary" type="button" disabled={!pasteText.trim()} onClick={parsePaste}>{t("识别内容")}</button>
              </div>

              {parsed ? (
                <div className="parse-result" aria-live="polite">
                  <div className="parse-result-head">
                    <strong>{t("已识别脚本")}</strong>
                    <span className="chip">{parsed.mode === "browser" ? t("浏览器") : "HTTP"}</span>
                  </div>
                  <dl className="parse-list">
                    <div><dt>{t("名称")}</dt><dd>{parsed.name}</dd></div>
                    {parsed.summary ? <div><dt>{t("说明")}</dt><dd>{parsed.summary}</dd></div> : null}
                    <div><dt>{t("运行参数")}</dt><dd>{parsed.params.length > 0 ? parsed.params.map((field) => field.label).join("、") : t("无需填写")}</dd></div>
                    <div><dt>{t("登录信息")}</dt><dd>{parsed.credentials.length > 0 ? parsed.credentials.map((field) => field.label).join("、") : t("不需要")}</dd></div>
                  </dl>
                  {parsed.credentialHelp ? <p className="field-help">{parsed.credentialHelp}</p> : null}
                  {parsed.notes.length > 0 ? (
                    <ul className="parse-notes">
                      {parsed.notes.map((note, index) => <li key={index}>{note}</li>)}
                    </ul>
                  ) : null}
                  <div className="form-actions">
                    <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void adoptParsed()}>
                      {saving ? t("正在创建…") : t("创建脚本并继续")}
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {!loading && step === 2 ? (
        <div className="wizard-body" key="step-2">
          <div className="wizard-script-summary">
            <div className="wizard-script-info">
              <span className="field-label">{t("已选脚本")}</span>
              <strong>{descriptor?.name ?? t("已删除脚本")}</strong>
              <p className="field-help">{descriptor?.summary ?? t("这个脚本已不在脚本库中，请更换后再保存。")}</p>
            </div>
            <button className="btn btn-text" type="button" onClick={() => setStep(1)}>{t("更换脚本")}</button>
          </div>

          <section className="form-section" data-wizard-params>
            <h2 className="section-title">{t("任务内容")}</h2>
            <p className="section-note">{t("填写脚本运行时要用的信息；带 * 的为必填，其余可以保持默认。")}</p>
            <Field label={t("任务名称")} required help={t("显示在任务列表里的名称，已经按脚本名自动填好。")}>
              <input className="input" value={taskName} onChange={(event) => setTaskName(event.target.value)} />
            </Field>
            {paramFields.length > 0 ? (
              <div className="form-grid">
                {paramFields.map((field) => (
                  <DescriptorField
                    key={field.key}
                    field={field}
                    value={params[field.key]}
                    secretOptions={field.type === "password" ? secretOptions : undefined}
                    onSecretChange={field.type === "password" ? (id) => setSecretId(id) : undefined}
                    onChange={(value) => { setParams({ ...params, [field.key]: value }); setError("") }}
                  />
                ))}
              </div>
            ) : (
              <p className="field-help">{t("这个脚本不需要额外参数。")}</p>
            )}
            <details className="advanced" onToggle={(event) => {
              const open = event.currentTarget.open
              setJsonOpen(open)
              if (open) setJsonText(JSON.stringify(collectParams() ?? params, null, 2))
            }}>
              <summary>{t("高级：直接编辑 JSON 参数")}</summary>
              <textarea className="textarea mono" value={jsonText} onChange={(event) => setJsonText(event.target.value)} aria-label={t("参数 JSON")} />
              <p className="field-help">{t("只有排查问题时才需要；普通情况请使用上面的表单。")}</p>
            </details>
          </section>

          <section className="form-section">
            <div className="section-head">
              <h2 className="section-title">{t("登录信息")}</h2>
              <button className="btn btn-text" type="button" onClick={() => setSecretModal(true)}><PlusIcon />{t("新建登录信息")}</button>
            </div>
            {credentialFields.length === 0 ? (
              <p className="field-help">{t("这个脚本不需要登录信息。")}</p>
            ) : (
              <>
                <p className="field-help">
                  {t("这个脚本需要：{fields}。直接填写即可，保存任务时会自动保存并关联，不会写进日志。", { fields: listText(credentialFields.map((field) => field.label || field.key)) })}</p>
                {secrets.length > 0 ? (
                  <div className="segmented segmented--sm" role="group" aria-label={t("登录信息来源")}>
                    <button
                      className={"segmented-item" + (credentialMode === "new" ? " is-active" : "")}
                      type="button"
                      aria-pressed={credentialMode === "new"}
                      onClick={() => { setCredentialMode("new"); setSecretId("") }}
                    >
                      {t("现在填写")}</button>
                    <button
                      className={"segmented-item" + (credentialMode === "existing" ? " is-active" : "")}
                      type="button"
                      aria-pressed={credentialMode === "existing"}
                      onClick={() => setCredentialMode("existing")}
                    >
                      {t("使用已有登录信息")}</button>
                  </div>
                ) : null}
                {credentialMode === "existing" && secrets.length > 0 ? (
                  <Field label={t("选择登录信息")} help={t("已保存的登录信息会加密存放，运行时自动带入。")}>
                    <select
                      className="select"
                      value={secretId}
                      onChange={(event) => { setSecretId(event.target.value); setError("") }}
                    >
                      <option value="">{t("请选择")}</option>
                      {secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name}</option>)}
                    </select>
                  </Field>
                ) : (
                  <div className="credential-form">
                    {credentialFields.map((field) => (
                      <Field
                        key={field.key}
                        label={field.label || field.key}
                        required={field.required}
                        help={field.help || (field.key.toUpperCase() === "COOKIE" ? t("从浏览器开发者工具里复制 Cookie 的值。") : undefined)}
                      >
                        <input
                          className="input"
                          type={field.type === "password" ? "password" : "text"}
                          autoComplete="off"
                          value={credentialValues[field.key] ?? ""}
                          placeholder={field.placeholder || (field.type === "password" ? t("粘贴登录信息") : "")}
                          onChange={(event) => { setCredentialValues({ ...credentialValues, [field.key]: event.target.value }); setError("") }}
                        />
                      </Field>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="form-section">
            <h2 className="section-title">{t("运行计划")}</h2>
            <p className="section-note">{t("按天、周、月或固定间隔选择，不用记 cron 表达式。下方会显示接下来 3 次运行时间。")}</p>
            <SchedulePicker
              cron={cron}
              timezone={timezone}
              scheduleType={scheduleType}
              runAt={runAt}
              onChange={(value) => { setCron(value); setError("") }}
              onTimezoneChange={setTimezone}
              onScheduleTypeChange={setScheduleType}
              onRunAtChange={setRunAt}
            />
          </section>

          <section className="form-section">
            <h2 className="section-title">{t("失败处理")}</h2>
            <p className="section-note">{t("网络抖动或对方站点慢时，先自动重试再记录失败。")}</p>
            <RetryPolicy
              retries={Number(retries) || 0}
              delayMs={Number(retryDelayMs) || 60000}
              onChange={(value) => setRetries(String(value))}
              onDelayChange={(value) => setRetryDelayMs(String(value))}
            />
            <Field label={t("单次最长等待（秒）")} help={t("单次尝试超过这个时间就中止，避免任务卡住。")}>
              <input
                className="input input--short"
                type="number"
                min={1}
                value={String(Math.max(1, Math.round((Number(timeoutMs) || 60000) / 1000)))}
                onChange={(event) => {
                  const seconds = Number(event.target.value)
                  setTimeoutMs(String(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000))
                }}
              />
            </Field>
          </section>

          <details className="advanced wizard-more">
            <summary>{t("结果怎么算成功（可选）")}</summary>
            <div className="wizard-advanced-body">
              <p className="field-help">{t("留空时以脚本返回的结果为准；填写后，引擎会再核对一次目标和证据。")}</p>
              <div className="form-grid">
                <Field label={t("预期目标")} help={t("完成后应该得到的值，例如 $5、12 积分。")}>
                  <input className="input" value={targetValue} placeholder="$5" onChange={(event) => setTargetValue(event.target.value)} />
                </Field>
                <Field label={t("成功标志")} help={t("结果里出现这段文字才算达成，例如 Check-in successful。")}>
                  <input className="input" value={targetKeyword} placeholder="Check-in successful" onChange={(event) => setTargetKeyword(event.target.value)} />
                </Field>
                <Field label={t("结果通知")}>
                  <select className="select" value={notifyPolicy} onChange={(event) => setNotifyPolicy(event.target.value as NotifyPolicy)}>
                    <option value="always">{t("每次运行后通知")}</option>
                    <option value="failure">{t("仅失败时通知")}</option>
                  </select>
                </Field>
                <Switch label={t("保存后启用这个任务")} checked={enabled} onChange={setEnabled} />
              </div>
            </div>
          </details>

          <div className="form-actions wizard-trial">
            <button className="btn btn-text" type="button" disabled={trialBusy} onClick={() => void trial()}>
              {trialBusy ? t("试运行中…") : <><span className="play-glyph" aria-hidden="true" />{t("先试运行一次")}</>}
            </button>
            <button className="btn btn-text" type="button" onClick={() => {
              setError(t("请检查必填参数与登录信息后重试"))
              document.querySelector("[data-wizard-params]")?.scrollIntoView({ block: "center" })
            }}>{t("修复参数")}</button>
          </div>

          {request.id ? (
            <div className="form-actions">
              <button className="btn btn-text btn-danger" type="button" onClick={() => setDeleteOpen(true)}><TrashIcon />{t("删除任务")}</button>
            </div>
          ) : null}

        </div>
      ) : null}

      {!loading ? (
        <div className="wizard-footer">
          {step === 2 ? (
            <>
              <button className="btn btn-text" type="button" onClick={() => setStep(1)}>{t("上一步")}</button>
              <button className="btn btn-text" type="button" disabled={saving} onClick={() => void save("run")}>{t("保存并立即运行")}</button>
              <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void save("enabled")}>{request.id ? t("保存修改") : t("保存并启用")}</button>
            </>
          ) : (
            <button className="btn btn-text" type="button" onClick={onClose}>{t("取消")}</button>
          )}
        </div>
      ) : null}

      {promptOpen ? (
        <PromptDialog
          onClose={() => setPromptOpen(false)}
          notify={notify}
          initialScenario={scenario}
          onApply={(suggestion) => {
            setTaskName(suggestion.name)
            setCron(suggestion.cron)
            setScheduleType("cron")
            setTargetValue(suggestion.targetValue)
            setTargetKeyword(suggestion.targetKeyword)
            setScenario(suggestion.scenario)
            setView("paste")
            setPromptOpen(false)
            setError("")
          }}
        />
      ) : null}

      {secretModal ? (
        <Modal title={t("新建登录信息")} onClose={() => setSecretModal(false)}>
          <SecretForm
            onDone={(created) => {
              if (created) {
                setSecrets((current) => [...current.filter((item) => item.id !== created.id), created])
                setSecretId(created.id)
                setCredentialMode("existing")
                notify(t("登录信息已创建并关联"))
              }
              setSecretModal(false)
            }}
            onCancel={() => setSecretModal(false)}
            notify={notify}
          />
        </Modal>
      ) : null}

      {deleteOpen ? (
        <ConfirmDialog
          title={t("删除任务")}
          description={t("删除后无法恢复，请确认继续。")}
          confirmLabel={t("删除")}
          onConfirm={() => void remove()}
          onCancel={() => setDeleteOpen(false)}
        />
      ) : null}
      </div>
    </div>,
    document.body
  )
}
