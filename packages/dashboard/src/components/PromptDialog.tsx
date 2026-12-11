import { useMemo, useState } from "react"
import { Modal } from "./Dialog"
import { Field } from "./Fields"
import { SchedulePicker } from "./SchedulePicker"
import { buildGenerationPrompt } from "../scriptSpec"
import { CheckIcon, ChevronRightIcon, CopyIcon, SparkIcon } from "../icons"
import type { Notify } from "../types"
import { describeCron } from "../utils"

type LoginKind = "cookie" | "account" | "none" | "browser"
type SuccessKind = "text" | "value" | "response"

export interface PromptSuggestion {
  name: string
  cron: string
  targetValue: string
  targetKeyword: string
}

const SCENARIOS: Array<{ value: string; label: string; goal: string; success: string }> = [
  { value: "checkin", label: "每日签到", goal: "每天登录后完成签到，领取当天的奖励；今天已经签到过时不要重复提交。", success: "页面出现「签到成功」或积分余额增加" },
  { value: "quota", label: "领取每日额度", goal: "每天领取一次免费额度，并记录领取后的账户余额。", success: "页面或接口返回领取成功，余额增加" },
  { value: "activity", label: "完成日常任务", goal: "完成站点要求的日常活跃任务，拿到对应的积分或成长值。", success: "任务状态变为已完成，或积分增加" },
  { value: "sync", label: "同步数据", goal: "定时读取站点上的数据并同步到自己的记录中，不修改站点内容。", success: "接口返回 200，且数据内容完整" },
  { value: "other", label: "其他场景", goal: "", success: "" }
]

const LOGIN_OPTIONS: Array<{ value: LoginKind; label: string; hint: string }> = [
  { value: "cookie", label: "用 Cookie 登录", hint: "最常见：从浏览器复制 Cookie，字段名用 COOKIE。" },
  { value: "account", label: "用账号密码登录", hint: "脚本会先打开登录页，再完成签到；字段名用 USERNAME 和 PASSWORD。" },
  { value: "browser", label: "浏览器里已有登录态", hint: "适合需要 JavaScript 渲染或人机验证的站点，使用浏览器模式。" },
  { value: "none", label: "不需要登录", hint: "公开页面或公开接口，不需要任何凭证。" }
]

const SUCCESS_OPTIONS: Array<{ value: SuccessKind; label: string; hint: string }> = [
  { value: "text", label: "页面出现成功文字", hint: "例如「签到成功」「已领取」。" },
  { value: "value", label: "余额或积分增加", hint: "例如积分从 86 变成 98，或额度增加 $5。" },
  { value: "response", label: "接口返回成功", hint: "例如 HTTP 200，或 JSON 里有 success 字段。" }
]

const STEPS = ["使用场景", "站点与登录", "成功判断", "运行计划"]

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
  } catch {
    return "Asia/Shanghai"
  }
}

function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}

export function PromptDialog({
  onClose,
  notify,
  onApply
}: {
  onClose: () => void
  notify: Notify
  onApply?: (suggestion: PromptSuggestion) => void
}) {
  const [step, setStep] = useState(0)
  const [scenario, setScenario] = useState("checkin")
  const [goal, setGoal] = useState(SCENARIOS[0]!.goal)
  const [site, setSite] = useState("")
  const [login, setLogin] = useState<LoginKind>("cookie")
  const [successKind, setSuccessKind] = useState<SuccessKind>("text")
  const [success, setSuccess] = useState(SCENARIOS[0]!.success)
  const [targetValue, setTargetValue] = useState("")
  const [extra, setExtra] = useState("")
  const [cron, setCron] = useState("0 9 * * *")
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [retries, setRetries] = useState(2)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")

  const scenarioLabel = SCENARIOS.find((item) => item.value === scenario)?.label ?? "每日任务"
  const loginOption = LOGIN_OPTIONS.find((item) => item.value === login) ?? LOGIN_OPTIONS[0]!
  const successOption = SUCCESS_OPTIONS.find((item) => item.value === successKind) ?? SUCCESS_OPTIONS[0]!

  const credentialLine = () => {
    if (login === "cookie") return "使用 Cookie 登录。凭证字段：COOKIE（必填）。不要写死 Cookie，从 ctx.secrets 读取。"
    if (login === "account") return "使用账号密码登录。凭证字段：USERNAME、PASSWORD（必填）；先打开登录页提交表单，再完成签到。"
    if (login === "browser") return "使用浏览器模式，依靠已保存的登录态或人工登录后的态；如需要凭证，声明 SESSION 字段并说明用途。"
    return "不需要登录，直接访问公开页面或接口。"
  }

  const prompt = useMemo(() => {
    const parts = [
      `场景：${scenarioLabel}。`,
      goal.trim() ? `具体目标：${goal.trim()}` : "",
      `登录方式：${credentialLine()}`,
      `成功判断：${successOption.label}${success.trim() ? `，具体是「${success.trim()}」` : ""}${targetValue.trim() ? `，期望拿到 ${targetValue.trim()}` : ""}。`,
      extra.trim() ? `补充说明：${extra.trim()}` : ""
    ].filter(Boolean)
    return buildGenerationPrompt({
      site,
      goal: parts.join("\n"),
      auth: credentialLine(),
      success,
      extra: `${extra.trim()}${extra.trim() ? "\n" : ""}运行计划：${describeCron(cron)}（时区 ${timezone}），失败自动重试 ${retries} 次。脚本只需完成站点动作并把结果写清楚，定时与重试由引擎负责。`
    })
  }, [scenarioLabel, goal, site, login, successKind, success, targetValue, extra, cron, timezone, retries])

  const canNext = () => {
    if (step === 0) return goal.trim().length > 0 || scenario !== "other"
    if (step === 1) return site.trim().length > 0
    if (step === 2) return successKind === "value" || successKind === "response" || success.trim().length > 0
    return true
  }

  const next = () => {
    if (!canNext()) {
      setError(step === 1 ? "请填写目标网站地址" : step === 2 ? "请填写成功判断依据" : "请说明任务目标")
      return
    }
    setError("")
    setStep((current) => Math.min(STEPS.length - 1, current + 1))
  }

  const copy = async () => {
    if (!site.trim() || !goal.trim()) {
      setError("请先填写目标网站和任务目标")
      return
    }
    if (!navigator.clipboard) {
      notify("当前环境不支持复制，请手动选择提示词")
      return
    }
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      notify("提示词已复制，可粘贴给外部 AI")
    } catch {
      notify("复制失败，请手动选择提示词")
    }
  }

  const apply = () => {
    if (!onApply) return
    const host = siteName(site)
    const keyword = successKind === "text" ? success : ""
    onApply({
      name: `${host ? host + " " : ""}${scenarioLabel}`,
      cron,
      targetValue: targetValue.trim(),
      targetKeyword: keyword.trim()
    })
    notify("已带入任务设置，继续粘贴生成的脚本即可")
    onClose()
  }

  return (
    <Modal title="按场景生成脚本提示词" onClose={onClose} wide>
      <div className="prompt-wizard">
        <ol className="prompt-steps" aria-label="引导步骤">
          {STEPS.map((label, index) => (
            <li key={label} className={index === step ? "is-active" : index < step ? "is-done" : ""}>
              <span className="prompt-step-index">{index < step ? <CheckIcon /> : index + 1}</span>
              <span>{label}</span>
              {index < STEPS.length - 1 ? <ChevronRightIcon className="prompt-step-arrow" /> : null}
            </li>
          ))}
        </ol>

        <div className="prompt-step-body">
          {step === 0 ? (
            <section className="prompt-question">
              <h3>这个任务想做什么？</h3>
              <p className="section-note">先选一个最接近的场景，我们会按这个场景补全提示词，你可以再改。</p>
              <div className="choice-grid">
                {SCENARIOS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card" + (scenario === item.value ? " is-active" : "")}
                    aria-pressed={scenario === item.value}
                    onClick={() => {
                      setScenario(item.value)
                      setGoal(item.goal)
                      setSuccess(item.success)
                      setError("")
                    }}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.goal || "用自己的话描述具体要完成什么"}</span>
                  </button>
                ))}
              </div>
              <Field label="具体目标" required help="一句话说明每天要完成什么，越具体越好。">
                <textarea
                  className="textarea"
                  value={goal}
                  placeholder="例如：每天登录后进入会员中心签到，领取当日积分；已经签到过时不要重复提交。"
                  onChange={(event) => { setGoal(event.target.value); setError(""); setCopied(false) }}
                />
              </Field>
            </section>
          ) : null}

          {step === 1 ? (
            <section className="prompt-question">
              <h3>在哪个网站，怎么登录？</h3>
              <p className="section-note">填首页或登录页都可以，脚本会自己寻找签到入口。</p>
              <Field label="目标网站" required help="完整地址，例如 https://www.example.com">
                <input
                  className="input"
                  value={site}
                  placeholder="https://www.example.com"
                  onChange={(event) => { setSite(event.target.value); setError(""); setCopied(false) }}
                />
              </Field>
              <div className="choice-grid choice-grid--two">
                {LOGIN_OPTIONS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card" + (login === item.value ? " is-active" : "")}
                    aria-pressed={login === item.value}
                    onClick={() => setLogin(item.value)}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {step === 2 ? (
            <section className="prompt-question">
              <h3>怎么判断这次成功了？</h3>
              <p className="section-note">选一个站点上稳定出现的信号，脚本会用它判断成功、已签到和失败。</p>
              <div className="choice-grid choice-grid--three">
                {SUCCESS_OPTIONS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card" + (successKind === item.value ? " is-active" : "")}
                    aria-pressed={successKind === item.value}
                    onClick={() => setSuccessKind(item.value)}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
              {successKind !== "response" || success ? (
                <Field label="具体信号" help={successKind === "value" ? "例如积分增加到 98，或余额增加 $5。" : "例如「签到成功」「已领取」。"}>
                  <input
                    className="input"
                    value={success}
                    placeholder={successKind === "value" ? "积分余额增加 12" : successKind === "response" ? "HTTP 200 且 success=true" : "签到成功"}
                    onChange={(event) => { setSuccess(event.target.value); setError(""); setCopied(false) }}
                  />
                </Field>
              ) : null}
              <Field label="期望拿到（可选）" help="完成后应该得到的值，用于结果对比。">
                <input
                  className="input"
                  value={targetValue}
                  placeholder="例如 $5 或 12 积分"
                  onChange={(event) => { setTargetValue(event.target.value); setCopied(false) }}
                />
              </Field>
              <Field label="补充说明（可选）" help="特殊限制、接口地址、需要绕过的验证等。">
                <textarea
                  className="textarea"
                  value={extra}
                  placeholder="例如：签到接口是 /api/daily，需要先请求 /api/login 获取 token。"
                  onChange={(event) => { setExtra(event.target.value); setCopied(false) }}
                />
              </Field>
            </section>
          ) : null}

          {step === 3 ? (
            <section className="prompt-question">
              <h3>什么时候运行，失败怎么办？</h3>
              <p className="section-note">这些设置会同时写进提示词，并可直接带入新建任务。</p>
              <SchedulePicker cron={cron} timezone={timezone} onChange={setCron} onTimezoneChange={setTimezone} />
              <div className="retry-inline">
                <span className="retry-label">失败自动重试</span>
                <div className="segmented segmented--sm" role="group" aria-label="失败重试次数">
                  {[0, 1, 2, 3].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={"segmented-item" + (retries === value ? " is-active" : "")}
                      aria-pressed={retries === value}
                      onClick={() => setRetries(value)}
                    >
                      {value === 0 ? "不重试" : value + " 次"}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>

        <div className="prompt-wizard-foot">
          <div className="prompt-wizard-nav">
            {step > 0 ? <button className="btn btn-text" type="button" onClick={() => { setStep(step - 1); setError("") }}>上一步</button> : <button className="btn btn-text" type="button" onClick={onClose}>取消</button>}
            {step < STEPS.length - 1 ? <button className="btn btn-primary" type="button" onClick={next}>下一步</button> : null}
          </div>
          {step === STEPS.length - 1 ? (
            <div className="prompt-wizard-actions">
              <button className="btn btn-secondary" type="button" onClick={() => void copy()}>
                {copied ? <CheckIcon /> : <CopyIcon />}{copied ? "已复制" : "复制提示词"}
              </button>
              {onApply ? <button className="btn btn-primary" type="button" onClick={apply}><SparkIcon />带入任务设置</button> : null}
              <button className="btn btn-text" type="button" onClick={onClose}>关闭</button>
            </div>
          ) : null}
        </div>
      </div>

      <details className="advanced prompt-preview-block">
        <summary>预览生成的提示词</summary>
        <textarea
          className="textarea mono prompt-output"
          value={prompt}
          readOnly
          aria-label="生成脚本提示词"
          onFocus={(event) => event.currentTarget.select()}
        />
      </details>
    </Modal>
  )
}
