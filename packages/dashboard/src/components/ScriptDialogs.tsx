import { useState } from "react"
import { api, errorMessage } from "../api"
import { CodeEditor, Modal } from "./Dialog"
import { Field } from "./Fields"
import { CloseIcon, PlusIcon } from "../icons"
import type { FieldDescriptor, Notify, ScriptDescriptor, TaskMode } from "../types"
import { safeScriptId } from "../utils"

interface Row {
  key: string
  label: string
  type: FieldDescriptor["type"]
  required: boolean
}

function toRows(fields: FieldDescriptor[]): Row[] {
  if (fields.length === 0) return []
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    required: field.required === true
  }))
}

function fromRows(rows: Row[]): FieldDescriptor[] {
  return rows
    .filter((row) => row.key.trim())
    .map((row) => ({
      key: row.key.trim(),
      label: row.label.trim() || row.key.trim(),
      type: row.type,
      ...(row.required ? { required: true } : {})
    }))
}

export function NewScriptDialog({
  script,
  source,
  onClose,
  onSaved,
  notify
}: {
  script?: ScriptDescriptor
  source?: ScriptDescriptor
  onClose: () => void
  onSaved: () => void
  notify: Notify
}) {
  const initial = script ?? source
  const [name, setName] = useState(script?.name ?? (source ? source.name + " 副本" : ""))
  const [mode, setMode] = useState<TaskMode>(initial?.mode ?? "http")
  const [description, setDescription] = useState(script?.description ?? source?.description ?? script?.summary ?? source?.summary ?? "")
  const [code, setCode] = useState(script?.code ?? source?.code ?? "")
  const [params, setParams] = useState<Row[]>(toRows(script?.params ?? source?.params ?? []))
  const [credentials, setCredentials] = useState<Row[]>(toRows(script?.credentials ?? source?.credentials ?? []))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const updateRow = (setter: (rows: Row[]) => void, rows: Row[], index: number, patch: Partial<Row>) => {
    setter(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const save = async () => {
    if (!name.trim()) {
      setError("请填写脚本名称")
      return
    }
    if (!code.trim()) {
      setError("脚本代码不能为空")
      return
    }
    setBusy(true)
    setError("")
    try {
      const input = {
        name: name.trim(),
        scriptId: script?.id ?? safeScriptId(name.trim()),
        mode,
        code,
        description: description.trim(),
        params: fromRows(params),
        credentials: fromRows(credentials)
      }
      if (script) await api.updateScript(script.id, input)
      else await api.createScript(input)
      notify(script ? "脚本已更新" : "脚本已保存")
      onSaved()
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const renderRows = (rows: Row[], setter: (rows: Row[]) => void, label: string) => (
    <div className="descriptor-rows">
      {rows.map((row, index) => (
        <div className="descriptor-row" key={index}>
          <input className="input" aria-label={label + "键"} placeholder="key" value={row.key} onChange={(event) => updateRow(setter, rows, index, { key: event.target.value })} />
          <input className="input" aria-label={label + "名称"} placeholder="显示名称" value={row.label} onChange={(event) => updateRow(setter, rows, index, { label: event.target.value })} />
          <select className="select" aria-label={label + "类型"} value={row.type} onChange={(event) => updateRow(setter, rows, index, { type: event.target.value as FieldDescriptor["type"] })}>
            <option value="text">文本</option>
            <option value="password">密码</option>
            <option value="number">数字</option>
            <option value="boolean">布尔</option>
            <option value="select">选择</option>
          </select>
          <label className="check-field">
            <input type="checkbox" checked={row.required} onChange={(event) => updateRow(setter, rows, index, { required: event.target.checked })} />
            <span>必填</span>
          </label>
          <button className="btn btn-icon" type="button" aria-label="移除" onClick={() => setter(rows.filter((_, i) => i !== index))}><CloseIcon /></button>
        </div>
      ))}
      <button className="btn btn-text" type="button" onClick={() => setter([...rows, { key: "", label: "", type: "text", required: false }])}><PlusIcon />添加{label}</button>
    </div>
  )

  return (
    <Modal title={script ? "编辑脚本" : source ? "复制为新脚本" : "新建脚本"} onClose={onClose} wide>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="form-grid">
        <Field label="名称" required>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="脚本 ID" help={script ? "已有脚本 ID 不可修改。" : "由名称自动生成，无需手动填写。"}>
          <input className="input mono" value={script?.id ?? (name.trim() ? safeScriptId(name.trim()) : "—")} readOnly />
        </Field>
        <Field label="运行模式">
          <select className="select" value={mode} onChange={(event) => setMode(event.target.value as TaskMode)}>
            <option value="http">HTTP</option>
            <option value="browser">浏览器</option>
          </select>
        </Field>
        <Field label="描述">
          <input className="input" value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
      </div>
      <section className="form-section">
        <h2 className="section-title">参数字段</h2>
        {renderRows(params, setParams, "参数")}
      </section>
      <section className="form-section">
        <h2 className="section-title">凭证字段</h2>
        {renderRows(credentials, setCredentials, "凭证")}
      </section>
      <section className="form-section">
        <h2 className="section-title">代码</h2>
        <CodeEditor value={code} onChange={setCode} />
      </section>
      <div className="dialog-actions">
        <button className="btn btn-text" type="button" onClick={onClose}>取消</button>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void save()}>{script ? "保存修改" : "保存脚本"}</button>
      </div>
    </Modal>
  )
}
