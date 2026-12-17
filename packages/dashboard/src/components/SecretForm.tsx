import { t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { Field, StatusLabel } from "./Fields"
import { LoadingRows } from "./States"
import { CloseIcon, EyeIcon, EyeOffIcon, PlusIcon } from "../icons"
import { describeSecretKey } from "../secretFields"
import type { Notify, SecretMeta, Task } from "../types"
import { describeSchedule } from "../utils"

interface Pair {
  key: string
  value: string
  touched: boolean
  existing: boolean
  revealed: boolean
}

function blankPair(): Pair {
  return { key: "", value: "", touched: false, existing: false, revealed: false }
}

export function SecretForm({
  id,
  tasks,
  onDone,
  onCancel,
  notify,
  initialName,
  initialKeys
}: {
  id?: string
  tasks?: Task[]
  onDone: (created?: SecretMeta) => void
  onCancel: () => void
  notify: Notify
  initialName?: string
  initialKeys?: string[]
}) {
  const initialKeySet = new Set((initialKeys ?? []).map((key) => key.trim()).filter(Boolean))
  const [name, setName] = useState(initialName ?? "")
  const [pairs, setPairs] = useState<Pair[]>(() => {
    const keys = Array.from(initialKeySet)
    if (keys.length === 0) return [blankPair()]
    return keys.map((key) => ({ key, value: "", touched: false, existing: false, revealed: false }))
  })
  const [loading, setLoading] = useState(Boolean(id))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!id) return
    let active = true
    setLoading(true)
    setError("")
    api.secret(id)
      .then(async (secret: SecretMeta) => {
        const stored = await api.secretValues(id)
        if (!active) return
        setName(secret.name)
        setPairs(secret.keys.length === 0
          ? [blankPair()]
          : secret.keys.map((key) => ({ key, value: stored[key] ?? "", touched: false, existing: true, revealed: false })))
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])

  // 函数式更新：连续增删/编辑不会读到过期闭包。
  const update = (index: number, patch: Partial<Pair>) => {
    setPairs((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }

  const remove = (index: number) => {
    setPairs((current) => current.filter((_, i) => i !== index))
  }

  const add = () => {
    setPairs((current) => [...current, blankPair()])
  }

  const save = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError(t("请填写名称后保存"))
      return
    }
    const valid = pairs.filter((pair) => pair.key.trim())
    if (valid.length === 0) {
      setError(t("请填写至少一个字段名"))
      return
    }
    const values: Record<string, string> = {}
    for (const pair of valid) {
      const key = pair.key.trim()
      if (Object.prototype.hasOwnProperty.call(values, key)) {
        setError(t("字段名 {key} 重复，请修改为不同的名称", { key }))
        return
      }
      if (!id && !pair.value) {
        // 失败恢复时预填的可选字段可以留空；普通新建表单仍要求填写。
        if (initialKeySet.has(key)) continue
        setError(t("请为 {key} 填写值", { key }))
        return
      }
      // 编辑时把读取到的完整值一并提交：服务端按整体覆盖保存。
      values[key] = pair.value
    }
    if (!id && Object.keys(values).length === 0) {
      setError(t("请填写至少一个值后保存"))
      return
    }
    setSaving(true)
    setError("")
    try {
      const saved = id
        ? await api.updateSecret(id, { name: trimmedName, values })
        : await api.createSecret({ name: trimmedName, values })
      notify(t("已保存"))
      onDone(saved)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingRows count={4} columns={[1]} />

  const used = id && tasks ? tasks.filter((task) => task.secretId === id) : []

  return (
    <form className="form form--secret" onSubmit={(event) => { event.preventDefault(); void save() }}>
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <section className="form-section">
        <h3 className="section-title">{t("名称")}</h3>
        <Field label={t("名称")} required>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
      </section>

      <section className="form-section">
        <h3 className="section-title">{t("字段")}</h3>
        <div className="secret-field-list">
          {pairs.map((pair, index) => (
            <div className="secret-field" key={index}>
              <div className="secret-field-key">
                <input
                  className="input"
                  aria-label={t("字段名")}
                  value={pair.key}
                  readOnly={pair.existing}
                  onChange={(event) => update(index, { key: event.target.value, touched: true })}
                />
                <span className="secret-key-hint">{describeSecretKey(pair.key)}</span>
              </div>
              <div className="secret-field-value">
                <input
                  className="input"
                  type={pair.revealed ? "text" : "password"}
                  aria-label={t("值")}
                  autoComplete="off"
                  value={pair.value}
                  placeholder={id ? t("填写新值") : t("填写值")}
                  onChange={(event) => update(index, { value: event.target.value, touched: true })}
                />
                <button
                  className="btn btn-icon reveal-btn"
                  type="button"
                  aria-label={pair.revealed ? t("隐藏值") : t("显示值")}
                  onClick={() => update(index, { revealed: !pair.revealed })}
                >
                  {pair.revealed ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
              <button
                className="btn btn-icon"
                type="button"
                aria-label={t("移除字段")}
                onClick={() => remove(index)}
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>
        <button className="btn btn-text" type="button" onClick={add}>
          <PlusIcon />{t("添加字段")}</button>
        <p className="field-help">{t("值会加密保存，点眼睛按钮可查看；编辑后保存会直接更新。")}</p>
      </section>

      {id && tasks ? (
        <section className="form-section">
          <h3 className="section-title">{t("引用任务")}</h3>
          {used.length === 0 ? (
            <ul className="usage-list">
              <li className="usage-item">{t("未被任何任务引用")}</li>
            </ul>
          ) : (
            <ul className="usage-list">
              {used.map((task) => (
                <li className="usage-item" key={task.id}>
                  <span>{task.name}</span>
                  <span>{describeSchedule(task)}</span>
                  <StatusLabel status={task.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <div className="drawer-actions">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? t("保存中…") : t("保存")}
        </button>
        <button className="btn btn-text" type="button" onClick={onCancel}>{t("取消")}</button>
      </div>
    </form>
  )
}
