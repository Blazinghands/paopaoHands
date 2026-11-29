import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { api, errorMessage } from "../api"
import { CodeEditor, ConfirmDialog, Modal } from "./Dialog"
import { DescriptorField, Field, SearchField, Switch } from "./Fields"
import { PromptDialog } from "./PromptDialog"
import { LoadingRows } from "./States"
import { SecretForm } from "./SecretForm"
import { ChevronRightIcon, CloseIcon, PlusIcon, SparkIcon, TrashIcon } from "../icons"
import { DESCRIPTOR_PATTERNS } from "../scriptSpec"
import type {
  CronPreview,
  FieldDescriptor,
  Notify,
  NotifyPolicy,
  ScriptDescriptor,
  SecretMeta,
  Task,
  TaskMode
} from "../types"
import {
  describeCron,
  fieldsDefaults,
  formatTime,
  normalizeParams,
  parseParamsJson,
  previewTimes,
  safeScriptId,
  scriptCredentials,
  scriptFields
} from "../utils"
import type { LogSource } from "./LogDrawer"
import { useOverlay } from "./useOverlay"

type SourceTab = "library" | "prompt" | "paste"
type Step = 1 | 2 | 3

export interface WizardRequest {
  id?: string
  initialScriptId?: string
  initialStep?: Step
  initialTab?: SourceTab
}

const PRESETS: Array<{ label: string; value: string }> = [
  { label: "每天 09:00", value: "0 9 * * *" },
  { label: "每 6 小时", value: "0 */6 * * *" },
  { label: "每周一", value: "0 9 * * 1" }
]

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** 轻量括号/字符串配对检查；正则字面量可能误报，仅作为编写提示。 */
function syntaxHint(code: string): { ok: boolean; text: string } {
  const closing: Record<string, string> = { "}": "{", ")": "(", "]": "[" }
  const stack: string[] = []
  let quote = ""
  let escaped = false
  let lineComment = false
  let blockComment = false
  for (let index = 0; index < code.length; index += 1) {
    const char = code[index] ?? ""
    const next = code[index + 1] ?? ""
    if (lineComment) {
      if (char === "\n") lineComment = false
      continue
    }
    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false
        index += 1
      }
      continue
    }
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (char === "\\") {
        escaped = true
      } else if (char === quote) {
        quote = ""
      }
      continue
    }
    if (char === "/" && next === "/") {
      lineComment = true
      index += 1
      continue
    }
    if (char === "/" && next === "*") {
      blockComment = true
      index += 1
      continue
    }
    if (char === "\"" || char === "'" || char === String.fromCharCode(96)) {
      quote = char
      continue
    }
    if (char === "{" || char === "(" || char === "[") {
      stack.push(char)
    } else if (char === "}" || char === ")" || char === "]") {
      if (stack[stack.length - 1] !== closing[char]) {
        return { ok: false, text: "括号配对不正确，多出 " + char }
      }
      stack.pop()
    }
  }
  if (quote) return { ok: false, text: "字符串未闭合" }
  if (blockComment) return { ok: false, text: "注释未闭合" }
  if (stack.length > 0) return { ok: false, text: "还有 " + stack.length + " 个括号未闭合（" + stack.join("") + "）" }
  return { ok: true, text: "括号配对正常，可继续" }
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
  const initialTab: SourceTab = request.initialTab ?? "library"
  const [tab, setTab] = useState<SourceTab>(initialTab)
  const [chosenScriptId, setChosenScriptId] = useState(request.initialScriptId ?? "")
  const [scriptSearch, setScriptSearch] = useState("")
  const [promptOpen, setPromptOpen] = useState(false)

  const [pasteName, setPasteName] = useState("")
  const [pasteMode, setPasteMode] = useState<TaskMode>("http")
  const [pasteCode, setPasteCode] = useState("")

  const [params, setParams] = useState<Record<string, unknown>>({})
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonText, setJsonText] = useState("{}")
  const [secretId, setSecretId] = useState("")
  const [secretModal, setSecretModal] = useState(false)
  const [trialBusy, setTrialBusy] = useState(false)

  const [taskName, setTaskName] = useState("")
  const [targetValue, setTargetValue] = useState("")
  const [targetKeyword, setTargetKeyword] = useState("")
  const [cron, setCron] = useState("0 9 * * *")
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [timeoutMs, setTimeoutMs] = useState("60000")
  const [retries, setRetries] = useState("0")
  const [enabled, setEnabled] = useState(true)
  const [notifyPolicy, setNotifyPolicy] = useState<NotifyPolicy>("always")
  const [cronPreview, setCronPreview] = useState<CronPreview | null>(null)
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
    setTimezone(task.timezone)
    setTimeoutMs(String(task.timeoutMs))
    setRetries(String(task.retries))
    setEnabled(task.enabled)
    setNotifyPolicy(task.notify ?? "always")
    setStep(2)
    if (!scriptList.find((script) => script.id === task.scriptId)) {
      setError("该任务使用的脚本已不存在，请更换脚本后保存")
    }
  }

  const descriptor = scripts.find((script) => script.id === chosenScriptId)
  const paramFields: FieldDescriptor[] = scriptFields(descriptor)
  const credentialFields = scriptCredentials(descriptor)
  const secretOptions = secrets.map((secret) => ({ id: secret.id, name: secret.name }))

  const pasted = useMemo(() => {
    const pick = (pattern: RegExp): string => {
      const match = pattern.exec(pasteCode)
      return match?.[1] ?? ""
    }
    return {
      id: pick(DESCRIPTOR_PATTERNS.id),
      name: pick(DESCRIPTOR_PATTERNS.name),
      mode: pick(DESCRIPTOR_PATTERNS.mode),
      syntax: syntaxHint(pasteCode)
    }
  }, [pasteCode])

  useEffect(() => {
    if (step !== 3 || !cron.trim()) return
    let active = true
    const timer = window.setTimeout(() => {
      api.previewCron(cron.trim(), timezone.trim() || defaultTimezone(), 3)
        .then((value) => { if (active) setCronPreview(value) })
        .catch(() => { if (active) setCronPreview(null) })
    }, 200)
    return () => { active = false; window.clearTimeout(timer) }
  }, [step, cron, timezone])

  const chooseScript = (script: ScriptDescriptor) => {
    setChosenScriptId(script.id)
    setParams(fieldsDefaults(scriptFields(script)))
    setJsonText("{}")
    setJsonOpen(false)
    setError("")
    setStep(2)
  }

  const adoptPaste = async () => {
    if (!pasteCode.trim()) {
      setError("请粘贴脚本代码")
      return
    }
    if (!pasted.syntax.ok) {
      setError("脚本语法尚未通过检查：" + pasted.syntax.text)
      return
    }
    const name = pasteName.trim() || pasted.name || "粘贴脚本"
    const mode: TaskMode = pasted.mode === "browser" || pasteMode === "browser" ? "browser" : "http"
    setSaving(true)
    setError("")
    try {
      const result = await api.createScript({
        name,
        scriptId: pasted.id || safeScriptId(name),
        mode,
        code: pasteCode,
        description: "粘贴脚本创建",
        params: [],
        credentials: []
      })
      setScripts((current) => [...current.filter((item) => item.id !== result.descriptor.id), result.descriptor])
      setChosenScriptId(result.descriptor.id)
      setParams({})
      setTaskName(name + " 任务")
      setStep(2)
      notify("脚本已保存，可继续配置任务")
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
        setError("参数 JSON 格式无效，请修正后继续")
        return null
      }
    }
    const missing = paramFields.filter((field) => field.required && String(params[field.key] ?? "").trim() === "")
    if (missing.length > 0) {
      setError("请填写必填参数：" + missing.map((field) => field.label).join("、"))
      return null
    }
    return normalizeParams(paramFields, params)
  }

  const trial = async () => {
    if (!chosenScriptId) {
      setError("请先选择脚本")
      return
    }
    const values = collectParams()
    if (!values) return
    setTrialBusy(true)
    setError("")
    try {
      const result = await api.trialScript(chosenScriptId, {
        params: values,
        ...(secretId ? { secretId } : {})
      })
      onOpenLog({ trial: result, title: "试运行结果" })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setTrialBusy(false)
    }
  }

  const save = async (intent: "draft" | "enabled" | "run") => {
    if (!chosenScriptId) {
      setError("请先选择脚本")
      return
    }
    const values = collectParams()
    if (!values) return
    const name = taskName.trim() || (descriptor?.name ?? "任务") + " 任务"
    if (!cron.trim()) {
      setError("请设置定时表达式")
      return
    }
    setSaving(true)
    setError("")
    try {
      const timeout = Number(timeoutMs)
      const retryCount = Number(retries)
      const input = {
        name,
        scriptId: chosenScriptId,
        mode: descriptor?.mode ?? "http",
        cron: cron.trim(),
        timezone: timezone.trim() || defaultTimezone(),
        enabled: intent !== "draft",
        secretId: secretId || null,
        params: values,
        ...(targetValue.trim() ? { targetValue: targetValue.trim() } : {}),
        ...(targetKeyword.trim() ? { targetKeyword: targetKeyword.trim() } : {}),
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 60000,
        retries: Number.isFinite(retryCount) && retryCount >= 0 ? retryCount : 0,
        notify: notifyPolicy
      }
      const task = request.id
        ? await api.updateTask(request.id, input)
        : await api.createTask(input)
      if (intent === "run") {
        const trigger = await api.runTask(task.id)
        onOpenLog({ runId: trigger.runId, title: task.name })
      }
      notify(intent === "draft" ? "已保存为草稿" : intent === "run" ? "已保存并加入运行队列" : "已保存并启用")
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
      notify("已删除")
      setDeleteOpen(false)
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
      setDeleteOpen(false)
    }
  }

  const { surfaceRef, onOverlayClick, onSurfaceKeyDown } = useOverlay<HTMLDivElement>(onClose)

  const library = scripts.filter((script) => {
    const query = scriptSearch.trim().toLowerCase()
    if (!query) return true
    return (
      script.name.toLowerCase().includes(query) ||
      script.summary.toLowerCase().includes(query) ||
      scriptFields(script).some((field) => field.key.toLowerCase().includes(query))
    )
  })

  const stepLabel = ["选择脚本", "参数与凭证", "定时与保存"]

  return createPortal(
    <div className="wizard-overlay" onClick={onOverlayClick}>
      <div
        className="wizard-surface"
        role="dialog"
        aria-modal="true"
        aria-label={request.id ? "编辑任务" : "新建任务"}
        ref={surfaceRef}
        onKeyDown={onSurfaceKeyDown}
      >
      <div className="wizard-head">
        <div className="wizard-heading">
          <h2 className="dialog-title">{request.id ? "编辑任务" : "新建任务"}</h2>
          <p className="field-help">三步完成：选脚本、配参数、设定时。</p>
        </div>
        <button className="btn btn-icon" type="button" aria-label="关闭" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <ol className="wizard-steps" aria-label="新建任务步骤">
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
          <p className="field-help">选一个脚本，或粘贴已有代码；参数与凭证会在下一步自动生成。</p>
          <div className="tab-row" role="tablist" aria-label="脚本来源">
            <button className="tab" type="button" role="tab" aria-selected={tab === "library"} onClick={() => setTab("library")}>从脚本库选择</button>
            <button className="tab" type="button" role="tab" aria-selected={tab === "prompt"} onClick={() => setTab("prompt")}><SparkIcon />获取提示词</button>
            <button className="tab" type="button" role="tab" aria-selected={tab === "paste"} onClick={() => setTab("paste")}>粘贴脚本</button>
          </div>

          {tab === "library" ? (
            <>
              <SearchField value={scriptSearch} onChange={setScriptSearch} placeholder="搜索脚本或参数" />
              {library.length === 0 ? (
                <div className="state-line state-empty">
                  <span>{scripts.length === 0 ? "脚本库为空" : "没有匹配的脚本"}</span>
                  <button className="btn btn-text" type="button" onClick={() => setTab("paste")}>粘贴脚本</button>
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
                          <span className="cell-sub">{script.summary || "暂无描述"}</span>
                          <div className="chip-row">
                            <span className="chip">{script.mode === "browser" ? "浏览器" : "HTTP"}</span>
                            {fields.slice(0, 3).map((field) => <span className="chip" key={field.key}>{field.key}</span>)}
                            {fields.length > 3 ? <span className="chip">+{fields.length - 3}</span> : null}
                            {creds.length > 0 ? <span className="chip">凭证 {creds.length}</span> : null}
                          </div>
                        </div>
                        <button className="btn btn-secondary" type="button" onClick={() => chooseScript(script)}>使用</button>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          ) : null}

          {tab === "prompt" ? (
            <div className="prompt-tab">
              <p className="field-help">把规范交给外部 AI 生成脚本，再把结果粘贴到「粘贴脚本」页签；面板不会调用生成服务。</p>
              <button className="btn btn-primary" type="button" onClick={() => setPromptOpen(true)}><SparkIcon />获取生成提示词</button>
            </div>
          ) : null}

          {tab === "paste" ? (
            <>
              <Field label="脚本名称" help="留空时使用代码中识别到的 name。">
                <input className="input" value={pasteName} placeholder="例如：站点签到" onChange={(event) => setPasteName(event.target.value)} />
              </Field>
              <Field label="运行模式">
                <select className="select" value={pasteMode} onChange={(event) => setPasteMode(event.target.value as TaskMode)}>
                  <option value="http">HTTP</option>
                  <option value="browser">浏览器</option>
                </select>
              </Field>
              <Field label="代码" required>
                <CodeEditor value={pasteCode} onChange={(value) => { setPasteCode(value); setError("") }} />
              </Field>
              <div className="paste-analysis" aria-live="polite">
                <div className="syntax-hint">
                  <span className="field-label">语法检查</span>
                  <span>{pasted.syntax.text}</span>
                </div>
                <div className="paste-preview">
                  <div className="preview-head">
                    <span className="field-label">识别到的 descriptor</span>
                    <button
                      className="btn btn-text"
                      type="button"
                      disabled={!pasted.id && !pasted.name}
                      onClick={() => {
                        if (pasted.name) setPasteName(pasted.name)
                        if (pasted.mode === "http" || pasted.mode === "browser") setPasteMode(pasted.mode)
                      }}
                    >
                      填入表单
                    </button>
                  </div>
                  <div className="meta meta--grid">
                    <div className="meta-row"><span className="meta-key">id</span><span className="meta-value mono">{pasted.id || "—"}</span></div>
                    <div className="meta-row"><span className="meta-key">name</span><span className="meta-value">{pasted.name || "—"}</span></div>
                    <div className="meta-row"><span className="meta-key">mode</span><span className="meta-value mono">{pasted.mode || "—"}</span></div>
                  </div>
                </div>
              </div>
              <div className="form-actions">
                <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void adoptPaste()}>使用此脚本</button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {!loading && step === 2 ? (
        <div className="wizard-body" key="step-2">
          <div className="breadcrumb">
            <span className="crumb">脚本：{descriptor?.name ?? "已删除脚本"}</span>
            <button className="btn btn-text" type="button" onClick={() => setStep(1)}>更换</button>
          </div>
          <p className="field-help">下面的表单由脚本描述生成；必填项标有 *，参数不会以原始 JSON 形式展示。</p>

          <section className="form-section" data-wizard-params>
            <h2 className="section-title">参数</h2>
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
              <p className="field-help">该脚本不需要额外参数。</p>
            )}
            <details className="advanced" onToggle={(event) => {
              const open = event.currentTarget.open
              setJsonOpen(open)
              if (open) setJsonText(JSON.stringify(collectParams() ?? params, null, 2))
            }}>
              <summary>高级：JSON 参数</summary>
              <textarea className="textarea mono" value={jsonText} onChange={(event) => setJsonText(event.target.value)} aria-label="参数 JSON" />
              <p className="field-help">仅用于排查问题，普通情况请使用上方表单。</p>
            </details>
          </section>

          <section className="form-section">
            <div className="section-head">
              <h2 className="section-title">凭证</h2>
              <button className="btn btn-text" type="button" onClick={() => setSecretModal(true)}><PlusIcon />新建凭证</button>
            </div>
            {credentialFields.length > 0 ? (
              <p className="field-help">脚本需要：{credentialFields.map((field) => field.label).join("、")}。选择凭证后，运行时代入明文。</p>
            ) : null}
            <Field label="关联凭证">
              <select className="select" value={secretId} onChange={(event) => setSecretId(event.target.value)}>
                <option value="">不关联</option>
                {secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name}</option>)}
              </select>
            </Field>
            {secretId ? (
              <p className="field-help">已选择：{secrets.find((secret) => secret.id === secretId)?.name ?? secretId}。明文不会再次显示。</p>
            ) : credentialFields.length > 0 ? (
              <p className="field-help">缺少凭证可能导致运行失败；可先试运行确认。</p>
            ) : null}
          </section>

          <section className="form-section">
            <h2 className="section-title">实现后的目标值</h2>
            <div className="form-grid">
              <Field label="目标值" help="预期结果，例如 $5 或 2500000 额度。">
                <input className="input" value={targetValue} placeholder="$5" onChange={(event) => setTargetValue(event.target.value)} />
              </Field>
              <Field label="证据关键词" help="实际结果包含该词时才算达成，例如 Check-in successful。">
                <input className="input" value={targetKeyword} placeholder="Check-in successful" onChange={(event) => setTargetKeyword(event.target.value)} />
              </Field>
            </div>
          </section>

          <div className="form-actions wizard-trial">
            <button className="btn btn-text" type="button" disabled={trialBusy} onClick={() => void trial()}>
              {trialBusy ? "试运行中…" : <><span className="play-glyph" aria-hidden="true" />试运行一次</>}
            </button>
            <button className="btn btn-text" type="button" onClick={() => {
              setError("请检查必填参数与凭证后重试")
              document.querySelector("[data-wizard-params]")?.scrollIntoView({ block: "center" })
            }}>修复参数</button>
          </div>

        </div>
      ) : null}

      {!loading && step === 3 ? (
        <div className="wizard-body" key="step-3">
          <div className="breadcrumb">
            <span className="crumb">脚本：{descriptor?.name ?? "已删除脚本"}</span>
            <button className="btn btn-text" type="button" onClick={() => setStep(1)}>更换</button>
          </div>

          <section className="form-section">
            <h2 className="section-title">运行时间</h2>
            <div className="presets">
              {PRESETS.map((preset) => (
                <button className="preset" type="button" key={preset.value} aria-pressed={cron.trim() === preset.value} onClick={() => setCron(preset.value)}>{preset.label}</button>
              ))}
              <button className="preset" type="button" aria-pressed={!PRESETS.some((preset) => preset.value === cron.trim())} onClick={() => setCron("")}>自定义</button>
            </div>
            <Field label="cron 表达式" required help={describeCron(cron)}>
              <input className="input mono" value={cron} placeholder="0 9 * * *" onChange={(event) => { setCron(event.target.value); setCronPreview(null) }} />
            </Field>
            <div className="cron-preview">
              <span className="field-label">接下来 3 次运行</span>
              {previewTimes(cronPreview).length > 0 ? (
                <ul className="time-list">
                  {previewTimes(cronPreview).map((time) => <li key={time} className="mono tabular">{formatTime(time)}</li>)}
                </ul>
              ) : (
                <p className="field-help">保存后可在任务列表查看下次运行时间。</p>
              )}
            </div>
          </section>

          <section className="form-section">
            <h2 className="section-title">任务选项</h2>
            <div className="form-grid">
              <Field label="任务名称" required>
                <input className="input" value={taskName} onChange={(event) => setTaskName(event.target.value)} />
              </Field>
              <Field label="时区">
                <input className="input" list="oac-wizard-timezones" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
                <datalist id="oac-wizard-timezones">
                  <option value="Asia/Shanghai" /><option value="UTC" /><option value="Asia/Tokyo" /><option value="Europe/London" />
                </datalist>
              </Field>
              <Field label="超时（毫秒）">
                <input className="input" type="number" min={0} value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} />
              </Field>
              <Field label="重试次数">
                <input className="input" type="number" min={0} value={retries} onChange={(event) => setRetries(event.target.value)} />
              </Field>
              <Field label="通知策略">
                <select className="select" value={notifyPolicy} onChange={(event) => setNotifyPolicy(event.target.value as NotifyPolicy)}>
                  <option value="always">每次运行后通知</option>
                  <option value="failure">仅失败时通知</option>
                </select>
              </Field>
              <Switch label="启用任务" checked={enabled} onChange={setEnabled} />
            </div>
          </section>

          {request.id ? (
            <div className="form-actions">
              <button className="btn btn-text btn-danger" type="button" onClick={() => setDeleteOpen(true)}><TrashIcon />删除任务</button>
            </div>
          ) : null}

        </div>
      ) : null}

      {!loading ? (
        <div className="wizard-footer">
          <button className="btn btn-text" type="button" onClick={() => setStep(step === 3 ? 2 : 1)}>上一步</button>
          {step === 2 ? (
            <>
              <button className="btn btn-text" type="button" disabled={saving} onClick={() => void save("run")}>保存并立即运行</button>
              <button className="btn btn-primary" type="button" onClick={() => setStep(3)}>下一步：定时<ChevronRightIcon /></button>
            </>
          ) : step === 3 ? (
            <>
              <button className="btn btn-text" type="button" disabled={saving} onClick={() => void save("draft")}>保存为草稿</button>
              <button className="btn btn-text" type="button" disabled={saving} onClick={() => void save("enabled")}>保存并启用</button>
              <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void save("run")}>保存并立即运行</button>
            </>
          ) : (
            <button className="btn btn-text" type="button" onClick={onClose}>取消</button>
          )}
        </div>
      ) : null}

      {promptOpen ? <PromptDialog onClose={() => setPromptOpen(false)} notify={notify} /> : null}

      {secretModal ? (
        <Modal title="新建凭证" onClose={() => setSecretModal(false)}>
          <SecretForm
            onDone={(created) => {
              if (created) {
                setSecrets((current) => [...current.filter((item) => item.id !== created.id), created])
                setSecretId(created.id)
                notify("凭证已创建并关联")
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
          title="删除任务"
          description="删除后无法恢复，请确认继续。"
          confirmLabel="删除"
          onConfirm={() => void remove()}
          onCancel={() => setDeleteOpen(false)}
        />
      ) : null}
      </div>
    </div>,
    document.body
  )
}
