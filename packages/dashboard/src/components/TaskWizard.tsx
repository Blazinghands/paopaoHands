import { listText, t } from "../i18n"
import { useEffect, useMemo, useRef, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Modal } from "./Dialog"
import { DescriptorField, Field, SearchField, StatusLabel, Switch } from "./Fields"
import { RetryPolicy } from "./RetryPolicy"
import { ScenarioPicker } from "./ScenarioPicker"
import { SchedulePicker } from "./SchedulePicker"
import { LoadingRows } from "./States"
import { SecretForm } from "./SecretForm"
import {
  AlertIcon,
  CheckIcon,
  ChevronLeftIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  LinkIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SlidersIcon,
  SparkIcon,
  TrashIcon
} from "../icons"
import { buildGenerationPrompt, parseGenerationOutput } from "../scriptSpec"
import type { ParsedScript } from "../scriptSpec"
import { scenarioByValue, scenarioSuccessSignal } from "../scenarios"
import type {
  FieldDescriptor,
  Notify,
  NotifyPolicy,
  ScheduleType,
  ScriptDescriptor,
  SecretMeta,
  Task,
  TrialResult
} from "../types"
import {
  describeCron,
  fieldsDefaults,
  normalizeParams,
  parseParamsJson,
  safeScriptId,
  scriptCredentials,
  scriptFields
} from "../utils"
import type { LogSource } from "./LogDrawer"

export interface WizardRequest {
  id?: string
  initialScriptId?: string
  initialStep?: 1 | 2
  initialTab?: "library" | "prompt" | "paste"
}

type SourceMode = "ai" | "library"
type LoginKind = "auto" | "cookie" | "account" | "browser" | "none"
type SuccessKind = "text" | "value" | "response"
type SideTab = "prompt" | "script"
type StudioStep = 1 | 2 | 3 | 4 | 5

interface StudioDraft {
  v?: number
  step?: StudioStep
  sourceMode?: SourceMode
  scenario?: string
  goal?: string
  site?: string
  loginKind?: LoginKind
  successKind?: SuccessKind
  success?: string
  targetValue?: string
  extra?: string
  noBrowser?: boolean
  taskName?: string
  params?: Record<string, unknown>
  secretId?: string
  credentialMode?: "existing" | "new"
  cron?: string
  scheduleType?: ScheduleType
  runAt?: string | null
  timezone?: string
  timeoutMs?: string
  retries?: string
  retryDelayMs?: string
  enabled?: boolean
  notifyPolicy?: NotifyPolicy
  chosenScriptId?: string
  pasteText?: string
  savedAt?: number
}

const DRAFT_PREFIX = "oac.task-studio."
const DRAFT_VERSION = 2

function draftKey(id?: string): string {
  return DRAFT_PREFIX + (id ?? "new")
}

function readDraft(key: string): StudioDraft | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    if ((parsed as StudioDraft).v !== DRAFT_VERSION) return null
    return parsed as StudioDraft
  } catch {
    return null
  }
}

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

function loginOptions(): Array<{ value: LoginKind; label: string; hint: string }> {
  return [
    { value: "auto", label: t("我不确定，让 AI 帮我判断"), hint: t("推荐。AI 会判断要不要登录、该用哪种方式，并用大白话告诉你要准备什么。") },
    { value: "browser", label: t("网站要打开网页、点按钮才能完成"), hint: t("脚本会在服务器上自动打开浏览器去点，不用你开着电脑或浏览器；要登录时仍需提供 Cookie 等登录信息。") },
    { value: "cookie", label: t("我可以复制浏览器里的一串登录信息"), hint: t("也就是 Cookie。从你平时用的浏览器复制一次，之后服务器自动带着它运行，不需要你开着浏览器。") },
    { value: "account", label: t("我可以用账号和密码登录"), hint: t("填写网站的用户名和密码，服务器会自动登录，不需要你开着浏览器。") },
    { value: "none", label: t("不用登录，谁都能看"), hint: t("公开页面或公开接口，不需要任何登录信息。") }
  ]
}

function successOptions(): Array<{ value: SuccessKind; label: string; hint: string }> {
  return [
    { value: "text", label: t("页面上出现一句提示"), hint: t("比如「签到成功」「已领取」「领取成功」。") },
    { value: "value", label: t("余额或积分变多了"), hint: t("比如积分从 86 变成 98，或者额度多了 $5。") },
    { value: "response", label: t("脚本能正常完成就行"), hint: t("不确定选哪个就选这个，或者保持默认。") }
  ]
}

function credentialLine(login: LoginKind): string {
  if (login === "auto") return t("用户不确定该怎么登录，请你根据目标网站自行判断。先说明运行方式：脚本在服务器上自动运行，用户不需要开着自己的电脑或浏览器；browser 模式由服务器内置 Chromium 按脚本自动打开网页并点击，是普通程序脚本（不是 AI Agent 临时操作），每次运行都是全新会话，不会自动读取用户本机浏览器的登录状态。能公开访问就不登录，优先用 HTTP；页面必须由浏览器渲染或点击时再用 browser 模式；需要登录时必须声明凭证字段（如 COOKIE、STORAGE_STATE 或 USERNAME、PASSWORD）让用户提供，并从 ctx.secrets 读取。请在 notes 里用大白话告诉用户：脚本怎么运行、需要准备什么登录信息、去哪里找。")
  if (login === "cookie") return t("使用 Cookie 登录信息。登录信息字段：COOKIE（必填）。不要写死，从 ctx.secrets 读取；脚本在服务器上自动运行，不需要用户开着浏览器。")
  if (login === "account") return t("使用账号密码登录。登录信息字段：USERNAME、PASSWORD（必填）；脚本在服务器上自动登录，再完成动作，不需要用户开着浏览器。")
  if (login === "browser") return t("请使用 browser 模式：脚本在服务器内置 Chromium 中自动打开网页并按步骤点击，不是 AI Agent，也不需要用户本机开着浏览器或一直登录。每次运行都是全新会话，不会读取用户本机浏览器的登录状态；如果网站需要登录，必须声明 COOKIE 或 STORAGE_STATE（或 USERNAME、PASSWORD）等凭证字段，从 ctx.secrets 读取并注入，不能假设已有登录态。请在 notes 里用大白话说明这些。")
  return t("不需要登录，直接访问公开页面或接口。")
}

function timeLabel(value: number): string {
  try {
    return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  } catch {
    return ""
  }
}

export function TaskWizard({
  request,
  onClose,
  onDone,
  notify,
  onOpenLog
}: {
  request: WizardRequest
  onClose: () => void
  onDone: () => void
  notify: Notify
  onOpenLog: (source: LogSource) => void
  live?: boolean
}) {
  const baseScenario = scenarioByValue("checkin")
  const draftRef = useRef<StudioDraft | null>(request.id ? null : readDraft(draftKey()))
  const draft = draftRef.current
  const savedRef = useRef(false)
  const loadedTaskRef = useRef<Task | null>(null)

  const [scripts, setScripts] = useState<ScriptDescriptor[]>([])
  const [secrets, setSecrets] = useState<SecretMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState("")

  const [sourceMode, setSourceMode] = useState<SourceMode>(draft?.sourceMode ?? (request.id || request.initialScriptId ? "library" : "ai"))
  const [scenario, setScenario] = useState(draft?.scenario ?? baseScenario.value)
  const [goal, setGoal] = useState(draft?.goal ?? t(baseScenario.goal))
  const [site, setSite] = useState(draft?.site ?? "")
  const [loginKind, setLoginKind] = useState<LoginKind>(draft?.loginKind ?? "auto")
  const [successKind, setSuccessKind] = useState<SuccessKind>(draft?.successKind ?? "text")
  const [success, setSuccess] = useState(draft?.success ?? scenarioSuccessSignal(baseScenario.value))
  const [targetValue, setTargetValue] = useState(draft?.targetValue ?? "")
  const [extra, setExtra] = useState(draft?.extra ?? "")
  const [noBrowser, setNoBrowser] = useState(draft?.noBrowser ?? false)

  const [chosenScriptId, setChosenScriptId] = useState(draft?.chosenScriptId ?? request.initialScriptId ?? "")
  const [scriptSearch, setScriptSearch] = useState("")
  const [pasteText, setPasteText] = useState(draft?.pasteText ?? "")
  const [pasteOpen, setPasteOpen] = useState(false)
  const [parsed, setParsed] = useState<ParsedScript | null>(null)
  const [parsing, setParsing] = useState(false)
  const [sideTab, setSideTab] = useState<SideTab>(request.id || request.initialScriptId || draft?.chosenScriptId ? "script" : "prompt")
  const [copied, setCopied] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)

  const [params, setParams] = useState<Record<string, unknown>>(draft?.params ?? {})
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonText, setJsonText] = useState("{}")
  const [secretId, setSecretId] = useState(draft?.secretId ?? "")
  const [credentialMode, setCredentialMode] = useState<"existing" | "new">(draft?.credentialMode ?? "existing")
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({})
  const [secretModal, setSecretModal] = useState(false)
  const [trialBusy, setTrialBusy] = useState(false)
  const [trialResult, setTrialResult] = useState<TrialResult | null>(null)
  const [trialError, setTrialError] = useState("")
  const [autoTrialNote, setAutoTrialNote] = useState("")

  const [taskName, setTaskName] = useState(draft?.taskName ?? "")
  const [cron, setCron] = useState(draft?.cron ?? "0 9 * * *")
  const [scheduleType, setScheduleType] = useState<ScheduleType>(draft?.scheduleType ?? "cron")
  const [runAt, setRunAt] = useState<string | null>(draft?.runAt ?? null)
  const [timezone, setTimezone] = useState(draft?.timezone ?? defaultTimezone())
  const [timeoutMs, setTimeoutMs] = useState(draft?.timeoutMs ?? "60000")
  const [retries, setRetries] = useState(draft?.retries ?? "2")
  const [retryDelayMs, setRetryDelayMs] = useState(draft?.retryDelayMs ?? "60000")
  const [enabled, setEnabled] = useState(draft?.enabled ?? true)
  const [notifyPolicy, setNotifyPolicy] = useState<NotifyPolicy>(draft?.notifyPolicy ?? "always")

  const [saving, setSaving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(draft?.savedAt ?? null)
  const [draftRestored, setDraftRestored] = useState(Boolean(draft))
  const [step, setStep] = useState<StudioStep>(
    draft?.step && draft.step >= 1 && draft.step <= 5
      ? draft.step
      : request.initialStep ?? (request.id || request.initialScriptId ? 2 : 1)
  )
  const [swapScriptOpen, setSwapScriptOpen] = useState(false)

  const descriptor = scripts.find((script) => script.id === chosenScriptId)
  const libraryReady = sourceMode === "library" && Boolean(descriptor)
  const paramFields: FieldDescriptor[] = scriptFields(descriptor)
  const credentialFields = scriptCredentials(descriptor)
  const secretOptions = secrets.map((secret) => ({ id: secret.id, name: secret.name }))
  const selectedSecret = secrets.find((secret) => secret.id === secretId)
  const secretMissingKeys = credentialFields
    .filter((field) => field.required && (!selectedSecret?.keys.includes(field.key) || (selectedSecret?.emptyKeys ?? []).includes(field.key)))
    .map((field) => field.label || field.key)
  const scenarioLabel = scenarioByValue(scenario).label
  const loginOpts = loginOptions()
  const successOpts = successOptions()
  const successOption = successOpts.find((item) => item.value === successKind) ?? successOpts[0]!

  const library = scripts.filter((script) => {
    const query = scriptSearch.trim().toLowerCase()
    if (!query) return true
    return (
      script.name.toLowerCase().includes(query) ||
      script.summary.toLowerCase().includes(query) ||
      scriptFields(script).some((field) => field.key.toLowerCase().includes(query))
    )
  })

  const prompt = useMemo(() => {
    const successLine = [
      successOption.label,
      success.trim(),
      targetValue.trim() ? `期望结果 ${targetValue.trim()}` : ""
    ].filter(Boolean).join("；")
    return buildGenerationPrompt({
      scenario: scenarioLabel,
      site,
      goal: goal.trim(),
      auth: credentialLine(loginKind),
      success: successLine,
      extra: `${extra.trim()}${extra.trim() ? "\n" : ""}运行计划：${describeCron(cron)}（时区 ${timezone}），失败自动重试 ${Number(retries) || 0} 次。脚本只需完成站点动作并把结果写清楚，定时与重试由引擎负责。`,
      noBrowser
    })
  }, [scenarioLabel, goal, site, loginKind, successKind, success, targetValue, extra, cron, timezone, retries, noBrowser])

  const missingParams = paramFields.filter((field) => field.required && String(params[field.key] ?? "").trim() === "")
  const filledNewCredentials = credentialFields.every((field) => !field.required || String(credentialValues[field.key] ?? "").trim().length > 0)
  const credentialDone = !descriptor
    ? false
    : credentialFields.length === 0
      || (credentialMode === "existing" && Boolean(secretId) && secretMissingKeys.length === 0)
      || (credentialMode === "new" && filledNewCredentials)
  const successDone = successKind === "value" || successKind === "response" || success.trim().length > 0
  const stepItems: Array<{ id: StudioStep; label: string; done: boolean }> = [
    { id: 1, label: t("任务"), done: goal.trim().length > 0 },
    { id: 2, label: t("脚本"), done: Boolean(descriptor) && missingParams.length === 0 },
    { id: 3, label: t("登录"), done: descriptor ? credentialDone : Boolean(loginKind) },
    { id: 4, label: t("计划"), done: scheduleType === "once" ? Boolean(runAt) : Boolean(cron.trim()) },
    { id: 5, label: t("成功"), done: successDone }
  ]

  function matchSecret(script: ScriptDescriptor, list: SecretMeta[]): string {
    if (!script.credentials.length) return ""
    const usable = list.filter((secret) =>
      script.credentials.every((field) =>
        secret.keys.includes(field.key) && (!field.required || !(secret.emptyKeys ?? []).includes(field.key))
      )
    )
    if (usable.length === 1) return usable[0]?.id ?? ""
    if (usable.length > 1) {
      const named = usable.find((secret) => secret.name.includes(script.name.slice(0, 2)))
      return named?.id ?? ""
    }
    return ""
  }

  function applyTask(task: Task, scriptList: ScriptDescriptor[]): void {
    const script = scriptList.find((item) => item.id === task.scriptId)
    setSourceMode("library")
    setChosenScriptId(task.scriptId)
    setParams({ ...task.params })
    setJsonText(JSON.stringify(task.params ?? {}, null, 2))
    setSecretId(task.secretId ?? "")
    setCredentialMode(task.secretId ? "existing" : "new")
    setCredentialValues({})
    setTaskName(task.name)
    setTargetValue(task.targetValue ?? "")
    setSuccessKind(task.targetKeyword ? "text" : task.targetValue ? "value" : "response")
    setSuccess(task.targetKeyword ?? "")
    setGoal(task.name)
    const urlParam = task.params && typeof task.params.url === "string" ? task.params.url : ""
    const otherUrl = task.params
      ? Object.values(task.params).find((value) => typeof value === "string" && /^https?:\/\//i.test(value))
      : ""
    setSite(urlParam || (typeof otherUrl === "string" ? otherUrl : ""))
    setCron(task.cron)
    setScheduleType(task.scheduleType ?? "cron")
    setRunAt(task.runAt ?? null)
    setTimezone(task.timezone)
    setTimeoutMs(String(task.timeoutMs))
    setRetries(String(task.retries))
    setRetryDelayMs(String(task.retryDelayMs ?? 60000))
    setEnabled(task.enabled)
    setNotifyPolicy(task.notify ?? "always")
    setSwapScriptOpen(false)
    if (!script) {
      setError(t("该任务使用的脚本已不存在，请更换脚本后保存"))
    }
    setStep(request.initialStep ?? 2)
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadFailed(false)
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
          loadedTaskRef.current = task
          try {
            window.localStorage.removeItem(draftKey(task.id))
          } catch {
            /* 清理旧草稿失败不影响编辑 */
          }
          applyTask(task, scriptList)
        } else if (request.initialScriptId && !draft) {
          const script = scriptList.find((item) => item.id === request.initialScriptId)
          if (script) {
            setChosenScriptId(script.id)
            setSourceMode("library")
            setParams(fieldsDefaults(scriptFields(script)))
            setJsonText("{}")
            setTaskName(t("{name} 任务", { name: script.name }))
            const matched = matchSecret(script, secretList)
            setSecretId(matched)
            setCredentialMode(matched ? "existing" : "new")
          }
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause))
          setLoadFailed(true)
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request.id, request.initialScriptId])

  useEffect(() => {
    if (request.id || loading || loadFailed || savedRef.current) return
    const key = draftKey(request.id)
    const timer = window.setTimeout(() => {
      const savedAt = Date.now()
      const payload: StudioDraft = {
        v: DRAFT_VERSION, step,
        sourceMode, scenario, goal, site, loginKind, successKind, success, targetValue, extra, noBrowser,
        taskName, params, secretId, credentialMode, cron, scheduleType, runAt, timezone, timeoutMs, retries,
        retryDelayMs, enabled, notifyPolicy, chosenScriptId, pasteText, savedAt
      }
      try {
        window.localStorage.setItem(key, JSON.stringify(payload))
        setDraftSavedAt(savedAt)
      } catch {
        /* 本地不可写时不影响填写 */
      }
    }, 450)
    return () => window.clearTimeout(timer)
  }, [
    loading, loadFailed, request.id, step, sourceMode, scenario, goal, site, loginKind, successKind, success,
    targetValue, extra, noBrowser, taskName, params, secretId, credentialMode, cron, scheduleType, runAt,
    timezone, timeoutMs, retries, retryDelayMs, enabled, notifyPolicy, chosenScriptId, pasteText
  ])

  function goToStep(next: StudioStep): void {
    setStep(next)
    try {
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch {
      window.scrollTo(0, 0)
    }
  }

  function pickScenario(value: string): void {
    const previous = scenarioByValue(scenario)
    const next = scenarioByValue(value)
    const previousSignal = scenarioSuccessSignal(previous.value)
    const goalIsDefault = !goal.trim() || goal.trim() === t(previous.goal)
    const successIsDefault = !success.trim() || success.trim() === t(previous.success) || success.trim() === previousSignal
    setScenario(value)
    if (goalIsDefault) setGoal(next.goal ? t(next.goal) : "")
    if (successIsDefault) setSuccess(scenarioSuccessSignal(next.value))
    setCopied(false)
    setTemplatesOpen(false)
    setError("")
  }

  function pickSuccessKind(value: SuccessKind): void {
    const scenarioDefault = t(scenarioByValue(scenario).success)
    const currentSignal = scenarioSuccessSignal(scenario)
    if (value !== successKind && (!success.trim() || success.trim() === scenarioDefault || success.trim() === currentSignal)) {
      setSuccess(value === "value" ? t("积分余额增加") : value === "response" ? t("HTTP 200 且 success=true") : t("签到成功"))
    }
    setSuccessKind(value)
    setError("")
    setCopied(false)
  }

  function chooseScript(script: ScriptDescriptor): void {
    const previousDefault = descriptor ? t("{name} 任务", { name: descriptor.name }) : ""
    setChosenScriptId(script.id)
    setParams(fieldsDefaults(scriptFields(script)))
    setJsonText("{}")
    setJsonOpen(false)
    const matched = matchSecret(script, secrets)
    setSecretId(matched)
    setCredentialMode(matched ? "existing" : "new")
    setCredentialValues({})
    setTaskName((current) => (!current.trim() || current === previousDefault ? t("{name} 任务", { name: script.name }) : current))
    setTrialResult(null)
    setTrialError("")
    setAutoTrialNote("")
    setError("")
  }

  function parsePaste(): void {
    setError("")
    setParsing(true)
    try {
      const next = parseGenerationOutput(pasteText)
      setParsed(next)
      notify(t("已识别到脚本，确认信息后创建"))
    } catch (cause) {
      setParsed(null)
      setError(errorMessage(cause))
    } finally {
      setParsing(false)
    }
  }

  const collectParams = (): Record<string, unknown> | null => {
    if (jsonOpen) {
      try {
        return parseParamsJson(jsonText)
      } catch {
        setError(t("参数 JSON 格式无效，请修正后继续"))
        goToStep(2)
        return null
      }
    }
    if (missingParams.length > 0) {
      setError(t("请填写必填参数：{fields}", { fields: listText(missingParams.map((field) => field.label)) }))
      goToStep(2)
      return null
    }
    return normalizeParams(paramFields, params)
  }

  const ensureSecret = async (name: string): Promise<string> => {
    if (credentialMode === "existing" && secretId) {
      if (secretMissingKeys.length > 0) {
        throw new Error(t("所选登录信息缺少或为空：{fields}。请填写新的登录信息后重试。", { fields: listText(secretMissingKeys) }))
      }
      return secretId
    }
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

  async function runTrialWith(
    scriptId: string,
    values: Record<string, unknown>,
    activeSecretId: string,
    target: string,
    keyword: string
  ): Promise<void> {
    setTrialBusy(true)
    setTrialError("")
    setTrialResult(null)
    setSideTab("script")
    try {
      const result = await api.trialScript(scriptId, {
        params: values,
        ...(activeSecretId ? { secretId: activeSecretId } : {}),
        ...(target.trim() ? { targetValue: target.trim() } : {}),
        ...(keyword.trim() ? { targetKeyword: keyword.trim() } : {})
      })
      setTrialResult(result)
      notify(t("试运行完成，结果已显示"))
    } catch (cause) {
      setTrialError(errorMessage(cause))
    } finally {
      setTrialBusy(false)
    }
  }

  const trial = async () => {
    if (!chosenScriptId) {
      setError(t("请先选择脚本"))
      goToStep(2)
      return
    }
    if (descriptor && credentialFields.length > 0 && !credentialDone) {
      const labels = credentialFields.filter((field) => field.required).map((field) => field.label || field.key)
      setTrialError("")
      setTrialResult(null)
      setAutoTrialNote(t("还差登录信息没填：{fields}。请先在左边第 3 步填好，再点「试运行」检查。", { fields: labels.join("、") }))
      notify(t("请先填写登录信息，再试运行"))
      goToStep(3)
      return
    }
    const values = collectParams()
    if (!values) return
    setError("")
    let activeSecret = ""
    try {
      activeSecret = await ensureSecret(taskName.trim() || descriptor?.name || t("任务"))
    } catch (cause) {
      setError(errorMessage(cause))
      return
    }
    await runTrialWith(
      chosenScriptId,
      values,
      activeSecret,
      targetValue,
      successKind === "text" ? success : ""
    )
  }

  const adoptParsed = async (): Promise<void> => {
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
      setSourceMode("ai")
      const defaults = { ...fieldsDefaults(scriptFields(result.descriptor)), ...(parsed.taskParams ?? {}) }
      setParams(defaults)
      setJsonText(JSON.stringify(defaults, null, 2))
      setTaskName(parsed.taskName || t("{name} 任务", { name: parsed.name }))
      setTargetValue((current) => current || parsed.targetValue || "")
      if (parsed.targetKeyword) {
        setSuccessKind("text")
        setSuccess(parsed.targetKeyword)
      }
      const credFields = scriptCredentials(result.descriptor)
      const requiredCreds = credFields.filter((field) => field.required)
      const generated = parsed.generatedSecrets ?? {}
      const generatedValues: Record<string, string> = {}
      for (const field of credFields) {
        const value = String(generated[field.key] ?? "").trim()
        if (value) generatedValues[field.key] = value
      }
      let matched = matchSecret(result.descriptor, secrets)
      let savedGenerated = false
      let generatedSaveFailed = false
      if (Object.keys(generatedValues).length > 0 && requiredCreds.every((field) => Boolean(generatedValues[field.key]))) {
        try {
          const secret = await api.createSecret({ name: t("{name} · 首次运行登录信息", { name: result.descriptor.name }), values: generatedValues })
          setSecrets((current) => [...current.filter((item) => item.id !== secret.id), secret])
          matched = secret.id
          savedGenerated = true
        } catch {
          generatedSaveFailed = true
          matched = ""
        }
      }
      setSecretId(matched)
      setCredentialMode(matched ? "existing" : "new")
      setCredentialValues({})
      setSideTab("script")
      setPasteText("")
      setPasteOpen(false)
      setParsed(null)
      setStep(2)
      setTrialResult(null)
      setTrialError("")
      setAutoTrialNote("")
      const missingRequiredParams = scriptFields(result.descriptor)
        .filter((field) => field.required && (defaults[field.key] === undefined || defaults[field.key] === null || String(defaults[field.key]).trim() === ""))
        .map((field) => field.label || field.key)
      if (requiredCreds.length > 0 && !matched) {
        setAutoTrialNote(generatedSaveFailed
          ? t("脚本已经建好了，但首次运行获取到的登录信息没能自动保存。请先在左边第 3 步重新填写登录信息（{fields}），填好后点右上角「试运行」检查一次。", { fields: requiredCreds.map((field) => field.label || field.key).join("、") })
          : t("脚本已经建好了，先不用试运行。请先在左边第 3 步填写登录信息（{fields}），填好后点右上角「试运行」检查一次。", { fields: requiredCreds.map((field) => field.label || field.key).join("、") }))
        setStep(3)
        notify(t("脚本已创建，请填写登录信息后试运行"))
      } else if (missingRequiredParams.length > 0) {
        setAutoTrialNote(t("脚本已经建好了，先不用试运行。请先在左边第 2 步填写：{fields}，填好后再点右上角「试运行」检查一次。", { fields: missingRequiredParams.join("、") }))
        notify(t("脚本已创建，请补全信息后试运行"))
      } else {
        notify(savedGenerated ? t("脚本已创建，首次运行的登录信息已自动保存，正在自动试运行…") : t("脚本已创建，正在自动试运行…"))
        void runTrialWith(result.descriptor.id, defaults, matched, parsed.targetValue ?? "", parsed.targetKeyword ?? "")
      }
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const save = async (intent: "enabled" | "run"): Promise<void> => {
    if (!chosenScriptId) {
      setError(t("请先选择脚本"))
      goToStep(2)
      return
    }
    const values = collectParams()
    if (!values) return
    const name = taskName.trim() || t("{name} 任务", { name: descriptor?.name ?? t("任务") })
    if (scheduleType === "once" ? !runAt : !cron.trim()) {
      setError(scheduleType === "once" ? t("请设置执行时间") : t("请设置运行时间"))
      goToStep(4)
      return
    }
    if (credentialFields.length > 0) {
      if (credentialMode === "existing" && secretId) {
        if (secretMissingKeys.length > 0) {
          setError(t("所选登录信息缺少或为空：{fields}。请填写新的登录信息后重试。", { fields: listText(secretMissingKeys) }))
          goToStep(3)
          return
        }
      } else if (credentialMode === "existing" && secrets.length > 0) {
        setError(t("请选择登录信息，或改为此处填写。"))
        goToStep(3)
        return
      } else {
        const missing = credentialFields.filter((field) => field.required && !String(credentialValues[field.key] ?? "").trim())
        if (missing.length > 0) {
          setError(t("请填写登录信息：{fields}", { fields: listText(missing.map((field) => field.label)) }))
          goToStep(3)
          return
        }
      }
    }
    setSaving(true)
    setError("")
    try {
      const activeSecretId: string = await ensureSecret(name)
      const timeout = Number(timeoutMs)
      const retryCount = Number(retries)
      const retryDelay = Number(retryDelayMs)
      const keyword = successKind === "text" ? success.trim() : ""
      const input = {
        name,
        scriptId: chosenScriptId,
        mode: descriptor?.mode ?? "http",
        cron: scheduleType === "once" ? "" : cron.trim(),
        scheduleType,
        runAt: scheduleType === "once" ? runAt : null,
        timezone: timezone.trim() || defaultTimezone(),
        enabled: intent === "enabled" ? true : enabled,
        secretId: activeSecretId || null,
        params: values,
        ...(targetValue.trim() ? { targetValue: targetValue.trim() } : {}),
        ...(keyword ? { targetKeyword: keyword } : {}),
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
      savedRef.current = true
      try {
        window.localStorage.removeItem(draftKey(request.id))
      } catch {
        /* 清理草稿失败不影响保存结果 */
      }
      notify(intent === "run" ? t("已保存并加入运行队列") : request.id ? t("已保存修改") : t("已保存并启用"))
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!request.id) return
    try {
      await api.deleteTask(request.id)
      savedRef.current = true
      try {
        window.localStorage.removeItem(draftKey(request.id))
      } catch {
        /* 清理草稿失败不影响删除结果 */
      }
      notify(t("已删除"))
      setDeleteOpen(false)
      onDone()
    } catch (cause) {
      setError(errorMessage(cause))
      setDeleteOpen(false)
    }
  }

  const resetNewForm = (): void => {
    const start = scenarioByValue("checkin")
    const initial = request.initialScriptId ? scripts.find((script) => script.id === request.initialScriptId) : undefined
    setSourceMode(initial ? "library" : "ai")
    setScenario(start.value)
    setGoal(t(start.goal))
    setSite("")
    setLoginKind("auto")
    setSuccessKind("text")
    setSuccess(scenarioSuccessSignal(start.value))
    setTargetValue("")
    setExtra("")
    setNoBrowser(false)
    setTaskName(initial ? t("{name} 任务", { name: initial.name }) : "")
    setParams(initial ? fieldsDefaults(scriptFields(initial)) : {})
    setJsonText("{}")
    setJsonOpen(false)
    const matched = initial ? matchSecret(initial, secrets) : ""
    setSecretId(matched)
    setCredentialMode(matched ? "existing" : "new")
    setCredentialValues({})
    setChosenScriptId(initial?.id ?? "")
    setPasteText("")
    setPasteOpen(false)
    setParsed(null)
    setTrialResult(null)
    setTrialError("")
    setAutoTrialNote("")
    setCron("0 9 * * *")
    setScheduleType("cron")
    setRunAt(null)
    setTimezone(defaultTimezone())
    setTimeoutMs("60000")
    setRetries("2")
    setRetryDelayMs("60000")
    setEnabled(true)
    setNotifyPolicy("always")
    setError("")
    setCopied(false)
    setSideTab(initial ? "script" : "prompt")
    setStep(1)
  }

  const discardDraft = (): void => {
    try {
      window.localStorage.removeItem(draftKey(request.id))
    } catch {
      /* 忽略本地存储错误 */
    }
    setDraftRestored(false)
    setDraftSavedAt(null)
    setDiscardOpen(false)
    if (request.id && loadedTaskRef.current) {
      applyTask(loadedTaskRef.current, scripts)
      setError("")
    } else {
      resetNewForm()
    }
    notify(t("已放弃本地草稿"))
  }

  const copyPrompt = async (): Promise<void> => {
    if (!navigator.clipboard) {
      notify(t("当前环境不支持复制，请手动选择提示词"))
      return
    }
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      notify(t("提示词已复制，发给 AI 后把返回内容粘贴回来"))
    } catch {
      notify(t("无法自动复制，请手动选择提示词"))
    }
  }

  const exportPrompt = (): void => {
    let host = "paopao"
    try {
      host = new URL(site).hostname.replace(/^www\./, "") || host
    } catch {
      /* 保留默认文件名 */
    }
    const stamp = new Date().toISOString().slice(0, 10)
    const filename = `${host}-prompt-${stamp}.md`.replace(/[\\/:*?"<>|]+/g, "-")
    try {
      const blob = new Blob([prompt], { type: "text/markdown;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      notify(t("提示词已导出"))
    } catch {
      notify(t("导出失败，请手动复制提示词"))
    }
  }

  const trialPanel = (
    <>
      {autoTrialNote ? <p className="studio-tip">{autoTrialNote}</p> : null}
      {trialBusy ? (
        <div className="studio-trial is-busy" role="status">
          <span className="run-pulse" aria-hidden="true" />
          <span>{t("正在自动试运行脚本…")}</span>
        </div>
      ) : null}
      {trialError ? (
        <div className="studio-trial is-error" role="alert">
          <AlertIcon />
          <span>{trialError}</span>
        </div>
      ) : null}
      {trialResult ? (
        <div className={"studio-trial is-" + trialResult.status}>
          <div className="studio-trial-head">
            <StatusLabel status={trialResult.status} />
            <strong>{t("最近一次试运行")}</strong>
          </div>
          <p>{trialResult.message}</p>
          {trialResult.achievedValue ? (
            <span className="studio-trial-meta">{t("实际结果：{value}", { value: trialResult.achievedValue })}</span>
          ) : null}
          <div className="studio-trial-actions">
            <button className="btn btn-sm btn-secondary" type="button" onClick={() => onOpenLog({ trial: trialResult, title: t("试运行结果") })}>
              {t("查看完整日志")}
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={trialBusy || !chosenScriptId} onClick={() => void trial()}>
              {t("重新试运行")}
            </button>
          </div>
        </div>
      ) : null}
    </>
  )

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="studio-topbar-left">
          <button className="btn btn-icon studio-back" type="button" aria-label={t("返回")} title={t("返回")} onClick={onClose}>
            <ChevronLeftIcon />
          </button>
          <div className="studio-title">
            <h1>{request.id ? t("编辑任务") : t("新建任务")}</h1>
            <p className="studio-draft">
              <span className={"studio-draft-dot" + (request.id || draftSavedAt ? " is-saved" : "")} aria-hidden="true" />
              {request.id ? (
                t("正在编辑已保存的任务配置，修改后点右上角「保存修改」")
              ) : (
                <>
                  {draftRestored ? t("已恢复本地草稿") : t("填写内容会自动暂存在本机")}
                  {draftSavedAt ? <> · {t("草稿已保存 {time}", { time: timeLabel(draftSavedAt) })}</> : null}
                  {draftRestored || draftSavedAt ? (
                    <button className="studio-link" type="button" onClick={() => setDiscardOpen(true)}>{t("放弃草稿")}</button>
                  ) : null}
                </>
              )}
            </p>
          </div>
        </div>
        <div className="studio-topbar-actions">
          {request.id ? (
            <button className="btn btn-icon btn-quiet-danger" type="button" aria-label={t("删除任务")} title={t("删除任务")} onClick={() => setDeleteOpen(true)}>
              <TrashIcon />
            </button>
          ) : null}
          <button
            className="btn btn-aurora"
            type="button"
            disabled={trialBusy || !chosenScriptId || loading}
            title={!chosenScriptId ? t("请先在「脚本」步骤准备好脚本") : undefined}
            onClick={() => void trial()}
          >
            {trialBusy ? t("试运行中…") : <><PlayIcon />{t("试运行")}</>}
          </button>
          <button
            className="btn btn-secondary"
            type="button"
            disabled={saving || loading || !chosenScriptId}
            title={!chosenScriptId ? t("请先在「脚本」步骤准备好脚本") : undefined}
            onClick={() => void save("run")}
          >
            {t("保存并立即运行")}
          </button>
          <button
            className="btn btn-primary btn-attention"
            type="button"
            disabled={saving || loading || !chosenScriptId}
            title={!chosenScriptId ? t("请先在「脚本」步骤准备好脚本") : undefined}
            onClick={() => void save("enabled")}
          >
            {saving ? t("保存中…") : request.id ? t("保存修改") : t("保存并启用")}
          </button>
        </div>
      </header>

      {loading ? (
        <div className="studio-loading"><LoadingRows count={6} columns={[2, 3]} /></div>
      ) : (
        <div className="studio-workspace">
          <main className="studio-pane studio-pane--form">
            <nav className="studio-steps" role="tablist" aria-label={t("任务填写步骤")}>
              {stepItems.map((item, index) => {
                const active = step === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={"studio-step" + (active ? " is-active" : "") + (item.done ? " is-done" : "")}
                    onClick={() => goToStep(item.id)}
                  >
                    <span className="studio-step-index" aria-hidden="true">{item.done && !active ? <CheckIcon /> : index + 1}</span>
                    <span className="studio-step-label">{item.label}</span>
                  </button>
                )
              })}
            </nav>
            <p className="studio-step-note">{t("点上方任意步骤都能切换，已经填的内容会自动保留。")}</p>

            <div className="studio-stage" key={step}>
              {error ? <p className="studio-error" role="alert">{error}</p> : null}

              {step === 1 ? (
                <>
                  <div className="studio-stage-head">
                    <span className="studio-kicker">{t("第 1 步，共 5 步")}</span>
                    <h2>{t("先说说，这个任务要做什么？")}</h2>
                    <p>{t("用大白话写清楚：打开哪个网站、要做什么、怎样算完成。不知道的可以先留空，AI 会帮你判断。")}</p>
                  </div>

                  <button className="studio-template-toggle" type="button" aria-expanded={templatesOpen} onClick={() => setTemplatesOpen((open) => !open)}>
                    <span className="chip">{t("场景模板")}</span>
                    <strong>{t(scenarioLabel)}</strong>
                    <span>{templatesOpen ? t("收起模板") : t("换一个常见例子")}</span>
                  </button>
                  {templatesOpen ? <ScenarioPicker value={scenario} onChange={pickScenario} /> : null}

                  <div className="studio-q-card studio-q-card--goal">
                    <label className="studio-q">
                      <span className="studio-q-head">
                        <span className="studio-q-icon studio-q-icon--prism" aria-hidden="true"><SparkIcon /></span>
                        <span className="studio-q-copy">
                          <span className="studio-q-title">{t("要做什么？")}<span className="studio-q-badge studio-q-badge--required">{t("必填")}</span></span>
                          <span className="studio-q-help">{t("用大白话说清楚：打开哪个网站、做什么、怎样算完成。")}</span>
                        </span>
                      </span>
                      <textarea
                        className="textarea studio-q-input"
                        value={goal}
                        placeholder={t("例如：每天早上打开某网站，点一下签到按钮，领到当天积分；已经签到过就告诉我。")}
                        onChange={(event) => { setGoal(event.target.value); setError(""); setCopied(false) }}
                      />
                    </label>
                  </div>

                  <div className="studio-optional">
                    <div className="studio-optional-head">
                      <strong>{t("补充信息")}</strong>
                      <span>{t("下面这些不知道都可以全部留空，AI 会自己判断。")}</span>
                    </div>
                    <div className="studio-optional-grid">
                      <label className="studio-q studio-q--tint studio-q--indigo">
                        <span className="studio-q-head">
                          <span className="studio-q-icon studio-q-icon--indigo" aria-hidden="true"><PencilIcon /></span>
                          <span className="studio-q-copy">
                            <span className="studio-q-title">{t("给任务起个名字")}<span className="studio-q-badge">{t("可不填")}</span></span>
                          </span>
                        </span>
                        <input
                          className="input studio-q-input"
                          value={taskName}
                          placeholder={t("例如：每天领积分")}
                          onChange={(event) => { setTaskName(event.target.value); setError("") }}
                        />
                        <span className="studio-q-help">{t("只是方便你在任务列表里认出来，以后也能改。")}</span>
                      </label>
                      <label className="studio-q studio-q--tint studio-q--cyan">
                        <span className="studio-q-head">
                          <span className="studio-q-icon studio-q-icon--cyan" aria-hidden="true"><LinkIcon /></span>
                          <span className="studio-q-copy">
                            <span className="studio-q-title">{t("网站地址")}<span className="studio-q-badge">{t("可不填")}</span></span>
                          </span>
                        </span>
                        <input
                          className="input studio-q-input"
                          value={site}
                          placeholder="https://www.example.com"
                          onChange={(event) => { setSite(event.target.value); setError(""); setCopied(false) }}
                        />
                        <span className="studio-q-help">{t("不知道就留空；AI 会根据任务描述自己找网站。")}</span>
                      </label>
                      <label className="studio-q studio-q--tint studio-q--pink studio-q--full">
                        <span className="studio-q-head">
                          <span className="studio-q-icon studio-q-icon--pink" aria-hidden="true"><SlidersIcon /></span>
                          <span className="studio-q-copy">
                            <span className="studio-q-title">{t("还有什么要补充的？")}<span className="studio-q-badge">{t("可不填")}</span></span>
                            <span className="studio-q-help">{t("比如签到按钮在哪里、有什么特别要求。不知道就留空。")}</span>
                          </span>
                        </span>
                        <textarea
                          className="textarea studio-q-input studio-q-input--short"
                          value={extra}
                          placeholder={t("例如：签到按钮在页面右上角；或者接口地址是 /api/daily。")}
                          onChange={(event) => { setExtra(event.target.value); setCopied(false) }}
                        />
                      </label>
                    </div>
                  </div>
                  <p className="studio-tip">{t("填好后点下面的「下一步」继续，右边的话也会实时更新。")}</p>
                </>
              ) : null}

              {step === 2 ? (
                <>
                  <div className="studio-stage-head">
                    <span className="studio-kicker">{t("第 2 步，共 5 步")}</span>
                    <h2>{t("脚本从哪里来？")}</h2>
                    <p>{t("可以请 AI 帮你写一个，也可以用脚本库里现成的。不确定就选第一个。")}</p>
                  </div>

                  <div className="mode-switch" role="group" aria-label={t("脚本来源")}>
                    <button
                      type="button"
                      className={"mode-option" + (sourceMode === "ai" ? " is-active" : "")}
                      aria-pressed={sourceMode === "ai"}
                      onClick={() => setSourceMode("ai")}
                    >
                      <span className="mode-option-icon" aria-hidden="true"><SparkIcon /></span>
                      <span className="mode-option-copy">
                        <strong>{t("请 AI 帮我写一个")}</strong>
                        <small>{t("右侧有提示词，复制给 AI 后把回复贴回来。")}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={"mode-option" + (sourceMode === "library" ? " is-active" : "")}
                      aria-pressed={sourceMode === "library"}
                      onClick={() => setSourceMode("library")}
                    >
                      <span className="mode-option-icon" aria-hidden="true"><FileIcon /></span>
                      <span className="mode-option-copy">
                        <strong>{t("用脚本库里现成的")}</strong>
                        <small>{t("已经有的脚本直接选，不用再问 AI。")}</small>
                      </span>
                    </button>
                  </div>

                  {request.id && sourceMode === "library" ? (
                    <div className="studio-edit-script-bar">
                      <span>
                        <span className="studio-kicker">{t("当前脚本")}</span>
                        <strong>{descriptor?.name ?? t("脚本已不存在，请更换脚本")}</strong>
                        {descriptor ? <small>{descriptor.summary || t("暂无描述")}</small> : null}
                      </span>
                      <button className="btn btn-secondary btn-sm" type="button" aria-expanded={swapScriptOpen} onClick={() => setSwapScriptOpen((open) => !open)}>
                        {swapScriptOpen ? t("收起脚本库") : t("更换脚本")}
                      </button>
                    </div>
                  ) : null}

                  {sourceMode === "library" ? (
                    !request.id || swapScriptOpen ? (
                    <div className="studio-script-library">
                      <SearchField value={scriptSearch} onChange={setScriptSearch} placeholder={t("搜索脚本或参数")} />
                      {library.length === 0 ? (
                        <p className="studio-tip">{scripts.length === 0 ? t("脚本库为空，先让 AI 生成一个脚本。") : t("没有匹配的脚本")}</p>
                      ) : (
                        <div className="studio-script-list">
                          {library.map((script) => {
                            const active = script.id === chosenScriptId
                            return (
                              <button
                                key={script.id}
                                type="button"
                                className={"studio-script-item" + (active ? " is-active" : "")}
                                aria-pressed={active}
                                onClick={() => { chooseScript(script); setSwapScriptOpen(false) }}
                              >
                                <span className="studio-script-item-head">
                                  <strong>{script.name}</strong>
                                  <span className="chip">{script.mode === "browser" ? t("浏览器") : "HTTP"}</span>
                                </span>
                                <span className="studio-script-item-desc">{script.summary || t("暂无描述")}</span>
                                {active ? <span className="studio-script-item-check" aria-hidden="true"><CheckIcon /></span> : null}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    ) : null
                  ) : (
                    <div className="studio-ai-hint">
                      <span className="studio-ai-hint-icon" aria-hidden="true"><SparkIcon /></span>
                      <div>
                        <strong>{t("右边已经准备好要发给 AI 的话")}</strong>
                        <p>{t("内容会自动跟着你的填写更新。点「复制提示词」发给 AI，再把 AI 的回复贴到右边「粘贴脚本」页。")}</p>
                      </div>
                      <button className="btn btn-secondary" type="button" onClick={() => setSideTab("prompt")}>{t("去右边复制提示词")}</button>
                    </div>
                  )}

                  {descriptor ? (
                    request.id ? null : (
                      <div className="studio-script-picked">
                        <span className="studio-script-picked-icon" aria-hidden="true"><FileIcon /></span>
                        <div className="studio-script-picked-copy">
                          <span className="studio-kicker">{t("当前脚本")}</span>
                          <strong>{descriptor.name}</strong>
                          <p>{descriptor.summary || t("暂无描述")}</p>
                        </div>
                        <span className="chip">{descriptor.mode === "browser" ? t("浏览器") : "HTTP"}</span>
                      </div>
                    )
                  ) : (
                    <div className="studio-empty-note">
                      <SparkIcon />
                      <div>
                        <strong>{t("还没有脚本")}</strong>
                        <p>{t("不用着急：点右边「复制提示词」发给 AI，再把 AI 回复整段贴到「粘贴脚本」页，系统会自动帮你建好并试运行。")}</p>
                      </div>
                    </div>
                  )}

                  {descriptor && paramFields.length > 0 ? (
                    <div className="studio-subblock">
                      <h3 className="studio-subtitle">{t("脚本运行需要这些信息")}</h3>
                      <p className="studio-subnote">{t("看不懂没关系，保持默认通常就可以；带红色星号的才需要填。")}</p>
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
                    </div>
                  ) : null}
                  {descriptor && paramFields.length === 0 ? (
                    <p className="studio-tip">{t("这个脚本不需要额外填写内容。")}</p>
                  ) : null}

                  {descriptor ? (
                    <div className="advanced">
                      <button
                        className="btn btn-text"
                        type="button"
                        aria-expanded={jsonOpen}
                        onClick={() => {
                          if (jsonOpen) {
                            try {
                              setParams(parseParamsJson(jsonText))
                              setJsonOpen(false)
                              setError("")
                            } catch {
                              setError(t("参数 JSON 格式无效，请修正后继续"))
                            }
                          } else {
                            setJsonText(JSON.stringify(params, null, 2))
                            setJsonOpen(true)
                          }
                        }}
                      >
                        {jsonOpen ? t("收起 JSON 参数") : t("高级：直接编辑 JSON 参数")}
                      </button>
                      {jsonOpen ? (
                        <>
                          <textarea className="textarea mono" value={jsonText} onChange={(event) => setJsonText(event.target.value)} aria-label={t("参数 JSON")} />
                          <p className="field-help">{t("只有排查问题时才需要；普通情况请使用上面的表单。")}</p>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}

              {step === 3 ? (
                <>
                  <div className="studio-stage-head">
                    <span className="studio-kicker">{t("第 3 步，共 5 步")}</span>
                    <h2>{t("这个网站要登录吗？")}</h2>
                    <p>{t("不确定就选第一个「让 AI 帮我判断」。选得不合适也没关系，AI 会在脚本说明里提醒你。")}</p>
                  </div>

                  <div className="option-list" role="group" aria-label={t("登录方式")}>
                    {loginOpts.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={"option-row" + (loginKind === item.value ? " is-active" : "")}
                        aria-pressed={loginKind === item.value}
                        onClick={() => { setLoginKind(item.value); setCopied(false); setError("") }}
                      >
                        <span className="option-radio" aria-hidden="true">{loginKind === item.value ? <CheckIcon /> : null}</span>
                        <span className="option-copy"><strong>{item.label}</strong><small>{item.hint}</small></span>
                      </button>
                    ))}
                  </div>

                  <div className="studio-runtime-note">
                    <strong>{t("脚本怎么运行？")}</strong>
                    <p>{t("不管哪种方式，脚本都在服务器上自动运行，不需要你开着自己的电脑或浏览器，也不用一直挂着页面。HTTP 模式直接请求网站；浏览器模式由服务器里的 Chromium 按脚本自动打开网页并点击。")}</p>
                    <p>{t("浏览器模式是固定脚本自动执行，不是 AI Agent 临时操作；每次运行都是全新浏览器，不会自动读取你电脑上的登录状态。如果网站需要登录，仍需提供一次 Cookie、账号密码等登录信息。")}</p>
                  </div>

                  <label className="prompt-toggle">
                    <input
                      type="checkbox"
                      checked={noBrowser}
                      onChange={(event) => { setNoBrowser(event.target.checked); setCopied(false) }}
                    />
                    <span>
                      <strong>{t("我的 AI 不能访问网页")}</strong>
                      <small>{t("这是指帮你写脚本的 AI 不能上网看页面。勾选后它会少猜网页细节，把要你确认的事写清楚；任务运行时仍由服务器自动打开网页或请求接口。")}</small>
                    </span>
                  </label>

                  {descriptor ? (
                    credentialFields.length > 0 ? (
                      <div className="studio-subblock">
                        <div className="studio-subblock-head">
                          <h3 className="studio-subtitle">{t("这个脚本需要的登录信息")}</h3>
                          <button className="btn btn-text" type="button" onClick={() => setSecretModal(true)}>
                            <PlusIcon />{t("新建登录信息")}
                          </button>
                        </div>
                        <p className="studio-subnote">{t("脚本需要：{fields}。可以选已经保存过的，也可以现在填；登录信息会加密保存，不会写进日志。", { fields: listText(credentialFields.map((field) => field.label || field.key)) })}</p>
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
                          <>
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
                            {selectedSecret && secretMissingKeys.length > 0 ? (
                              <div className="studio-secret-warning" role="alert">
                                <p>{t("所选登录信息缺少或为空：{fields}。", { fields: listText(secretMissingKeys) })}</p>
                                <button
                                  className="btn btn-text"
                                  type="button"
                                  onClick={() => { setCredentialMode("new"); setSecretId(""); setError("") }}
                                >
                                  {t("改为此处填写")}
                                </button>
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <div className="studio-fields">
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
                            <p className="field-help">{t("为安全起见，登录信息不会写入本地草稿，保存任务时会加密保存。")}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="studio-tip">{t("这个脚本不需要登录信息，可以直接用。")}</p>
                    )
                  ) : (
                    <div className="studio-empty-note">
                      <p>{t("现在还没有脚本，暂时不用填登录信息。等脚本准备好后，这里会自动告诉你需要填什么。")}</p>
                    </div>
                  )}
                </>
              ) : null}

              {step === 4 ? (
                <>
                  <div className="studio-stage-head">
                    <span className="studio-kicker">{t("第 4 步，共 5 步")}</span>
                    <h2>{t("什么时候自动运行？")}</h2>
                    <p>{t("不确定就保持默认：每天早上 9 点运行一次。以后随时可以改。")}</p>
                  </div>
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
                  <details className="studio-disclosure">
                    <summary>{t("高级设置（一般不用改）")}</summary>
                    <div className="studio-subblock">
                      <RetryPolicy
                        retries={Number(retries) || 0}
                        delayMs={Number(retryDelayMs) || 60000}
                        onChange={(value) => setRetries(String(value))}
                        onDelayChange={(value) => setRetryDelayMs(String(value))}
                      />
                      <Field label={t("单次最长等待（秒）")} help={t("一次运行超过这个时间就停下，避免一直卡住。")}>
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
                    </div>
                  </details>
                </>
              ) : null}

              {step === 5 ? (
                <>
                  <div className="studio-stage-head">
                    <span className="studio-kicker">{t("第 5 步，共 5 步")}</span>
                    <h2>{t("怎样才算成功？")}</h2>
                    <p>{t("站点上出现什么提示就说明成功了？不确定就保持默认，AI 会按常见提示判断。")}</p>
                  </div>

                  <div className="option-list" role="group" aria-label={t("成功判断方式")}>
                    {successOpts.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={"option-row" + (successKind === item.value ? " is-active" : "")}
                        aria-pressed={successKind === item.value}
                        onClick={() => pickSuccessKind(item.value)}
                      >
                        <span className="option-radio" aria-hidden="true">{successKind === item.value ? <CheckIcon /> : null}</span>
                        <span className="option-copy"><strong>{item.label}</strong><small>{item.hint}</small></span>
                      </button>
                    ))}
                  </div>

                  <div className="studio-fields">
                    <Field label={t("成功时会看到什么字？（可以不填）")} help={t("写越短越好，例如「签到成功」「领取成功」；不确定就留空。")}>
                      <input
                        className="input"
                        value={success}
                        placeholder={successKind === "value" ? t("积分余额增加 12") : successKind === "response" ? t("HTTP 200 且 success=true") : t("签到成功")}
                        onChange={(event) => { setSuccess(event.target.value); setError(""); setCopied(false) }}
                      />
                    </Field>
                  </div>

                  <div className="studio-subblock">
                    <h3 className="studio-subtitle">{t("完成后怎么通知你？")}</h3>
                    <div className="form-grid">
                      <Field label={t("结果通知")}>
                        <select className="select" value={notifyPolicy} onChange={(event) => setNotifyPolicy(event.target.value as NotifyPolicy)}>
                          <option value="always">{t("每次运行后通知")}</option>
                          <option value="failure">{t("仅失败时通知")}</option>
                        </select>
                      </Field>
                      <div className="studio-switch-row">
                        <Switch label={t("保存后启用这个任务")} checked={enabled} onChange={setEnabled} />
                      </div>
                    </div>
                  </div>

                  <details className="studio-disclosure">
                    <summary>{t("高级设置（一般不用改）")}</summary>
                    <div className="studio-subblock">
                      <Field label={t("预期目标（可选）")} help={t("完成后应该得到的值，用于结果对比；不确定就留空。")}>
                        <input
                          className="input"
                          value={targetValue}
                          placeholder={t("例如 $5 或 12 积分")}
                          onChange={(event) => { setTargetValue(event.target.value); setCopied(false) }}
                        />
                      </Field>
                    </div>
                  </details>

                  <p className="studio-tip">{t("这条任务会按上面的计划自动运行；保存后可以在任务列表里随时暂停或修改。")}</p>
                </>
              ) : null}

              <div className="studio-stage-nav">
                {step > 1 ? (
                  <button className="btn btn-secondary" type="button" onClick={() => goToStep((step - 1) as StudioStep)}>
                    {t("上一步")}
                  </button>
                ) : <span />}
                {step < 5 ? (
                  <button className="btn btn-primary" type="button" onClick={() => goToStep((step + 1) as StudioStep)}>
                    {t("下一步：{label}", { label: t(stepItems[step]?.label ?? "") })}
                  </button>
                ) : null}
              </div>
            </div>
          </main>

          <aside className="studio-pane studio-pane--ai" aria-label={libraryReady ? t("当前脚本信息") : t("AI 提示词与粘贴脚本")}>
            <div className="studio-side-head">
              {libraryReady && descriptor ? (
                <div>
                  <span className="studio-kicker">{t("当前脚本")}</span>
                  <h2>{descriptor.name}</h2>
                </div>
              ) : (
                <>
                  <div>
                    <span className="studio-kicker">{t("AI 助手")}</span>
                    <h2>{t("把这段话复制给 AI，它就会帮你写脚本")}</h2>
                  </div>
                  <div className="studio-side-tabs" role="tablist" aria-label={t("提示词与粘贴脚本")}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sideTab === "prompt"}
                      className={"studio-side-tab" + (sideTab === "prompt" ? " is-active" : "")}
                      onClick={() => setSideTab("prompt")}
                    >
                      {t("提示词")}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sideTab === "script"}
                      className={"studio-side-tab" + (sideTab === "script" ? " is-active" : "")}
                      onClick={() => setSideTab("script")}
                    >
                      {t("粘贴脚本")}
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="studio-side-body">
              {libraryReady && descriptor ? (
                <>
                  <p className="studio-ai-lead">{descriptor.description ?? descriptor.summary ?? t("暂无描述")}</p>
                  <div className="studio-selected-script">
                    <dl className="parse-list studio-script-facts">
                      <div><dt>{t("运行方式")}</dt><dd>{descriptor.mode === "browser" ? t("服务器浏览器自动打开网页") : t("HTTP 直接请求")}</dd></div>
                      <div><dt>{t("运行参数")}</dt><dd>{paramFields.length > 0 ? listText(paramFields.map((field) => field.label || field.key)) : t("无需填写")}</dd></div>
                      <div><dt>{t("登录信息")}</dt><dd>{credentialFields.length > 0 ? listText(credentialFields.map((field) => field.label || field.key)) : t("不需要")}</dd></div>
                    </dl>
                  </div>
                  {trialPanel}
                </>
              ) : sideTab === "prompt" ? (
                <>
                  <p className="studio-ai-lead">{t("左边填的内容会自动更新这段话。就算有几项空着也没关系，AI 会根据已有信息生成能运行的脚本，并告诉你还缺什么。")}</p>
                  <textarea
                    className="textarea mono studio-prompt"
                    value={prompt}
                    readOnly
                    aria-label={t("生成的提示词")}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <div className="studio-side-actions">
                    <button className="btn btn-primary btn-attention" type="button" onClick={() => void copyPrompt()}>
                      {copied ? <CheckIcon /> : <CopyIcon />}{copied ? t("已复制") : t("复制提示词")}
                    </button>
                    <button className="btn btn-secondary" type="button" onClick={exportPrompt}>
                      <DownloadIcon />{t("导出 .md")}
                    </button>
                  </div>
                  <ol className="studio-hint-steps">
                    <li>{t("点上面的「复制提示词」按钮，把这段话复制下来。")}</li>
                    <li>{t("打开你常用的 AI 聊天窗口（例如 OpenCode），整段粘贴发送。")}</li>
                    <li>{t("把 AI 的回复整段复制，切到「粘贴脚本」页粘贴；系统会自动帮你建好脚本并试运行。")}</li>
                  </ol>
                </>
              ) : (
                <>
                  {descriptor && !pasteOpen && !pasteText.trim() ? (
                    <div className="studio-script-ready">
                      <p className="studio-ai-lead">{autoTrialNote ? t("脚本已经准备好，但还差一些信息才能试运行，请看下面的提示。") : t("脚本已经准备好，并且已经自动试运行过了。想换脚本时，再粘贴新的 AI 回复。")}</p>
                      <button className="btn btn-secondary" type="button" onClick={() => { setPasteOpen(true); setParsed(null) }}>
                        {t("换一个脚本")}
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="studio-ai-lead">
                        {descriptor
                          ? t("把新的 AI 回复粘贴到下面，再点「创建脚本并自动试运行」。")
                          : t("把 AI 回复的整段内容粘贴到下面；如果已经贴过了，直接点「创建脚本并自动试运行」。")}
                      </p>
                      <textarea
                        className="textarea mono studio-paste"
                        value={pasteText}
                        placeholder={descriptor ? t("要换脚本的话，把新的 AI 回复粘贴到这里…") : t("把 AI 的完整回复粘贴到这里…")}
                        aria-label={t("AI 返回内容")}
                        onChange={(event) => { setPasteText(event.target.value); setParsed(null); setError("") }}
                      />
                      <div className="studio-side-actions">
                        <button className="btn btn-secondary" type="button" disabled={!pasteText.trim() || parsing} onClick={parsePaste}>
                          {t("识别内容")}
                        </button>
                        <button className="btn btn-primary btn-attention" type="button" disabled={saving || !pasteText.trim()} onClick={() => void adoptParsed()}>
                          {saving ? t("正在创建…") : t("创建脚本并自动试运行")}
                        </button>
                        {descriptor ? (
                          <button className="btn btn-text" type="button" onClick={() => { setPasteOpen(false); setPasteText(""); setParsed(null) }}>
                            {t("取消更换")}
                          </button>
                        ) : null}
                      </div>
                    </>
                  )}

                  {parsed ? (
                    <div className="parse-result studio-parsed" aria-live="polite">
                      <div className="parse-result-head">
                        <strong>{t("已识别脚本")}: {parsed.name}</strong>
                        <span className="chip">{parsed.mode === "browser" ? t("浏览器") : "HTTP"}</span>
                      </div>
                      {parsed.summary ? <p className="field-help">{parsed.summary}</p> : null}
                      <dl className="parse-list">
                        <div><dt>{t("运行参数")}</dt><dd>{parsed.params.length > 0 ? parsed.params.map((field) => field.label).join("、") : t("无需填写")}</dd></div>
                        <div><dt>{t("登录信息")}</dt><dd>{parsed.credentials.length > 0 ? parsed.credentials.map((field) => field.label).join("、") : t("不需要")}</dd></div>
                      </dl>
                      {parsed.notes.length > 0 ? (
                        <ul className="parse-notes">
                          {parsed.notes.map((note, index) => <li key={index}>{note}</li>)}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}

                  {descriptor ? (
                    <div className="studio-selected-script">
                      <span className="studio-kicker">{t("当前脚本")}</span>
                      <strong>{descriptor.name}</strong>
                      <p>{descriptor.summary || t("暂无描述")}</p>
                    </div>
                  ) : null}

                  {trialPanel}
                </>
              )}
            </div>
          </aside>
        </div>
      )}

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

      {discardOpen ? (
        <ConfirmDialog
          title={t("放弃本地草稿")}
          description={t("会清空本机暂存的填写内容，恢复为初始状态或已保存的任务内容。")}
          confirmLabel={t("放弃草稿")}
          onConfirm={discardDraft}
          onCancel={() => setDiscardOpen(false)}
        />
      ) : null}
    </div>
  )
}
