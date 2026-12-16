import { t } from "../i18n"
import { useMemo, useRef, useState } from "react"
import { Modal } from "./Dialog"
import { Field } from "./Fields"
import { SchedulePicker } from "./SchedulePicker"
import { buildGenerationPrompt } from "../scriptSpec"
import { scenarioByValue, scenarioSuccessSignal } from "../scenarios"
import { ScenarioPicker } from "./ScenarioPicker"
import { CheckIcon, ChevronRightIcon, CopyIcon, DownloadIcon, SparkIcon } from "../icons"
import type { Notify } from "../types"
import { describeCron } from "../utils"

type LoginKind = "cookie" | "account" | "none" | "browser"
type SuccessKind = "text" | "value" | "response"

export interface PromptSuggestion {
  name: string
  cron: string
  targetValue: string
  targetKeyword: string
  scenario: string
}

function loginOptions(): Array<{ value: LoginKind; label: string; hint: string }> {
  return [
    { value: "cookie", label: t("用浏览器登录信息"), hint: t("最常见：从浏览器复制 Cookie 或登录后的一串登录信息。服务器自动运行，不需要你开着浏览器。") },
    { value: "account", label: t("用账号和密码"), hint: t("服务器自动用账号密码登录并完成任务，不需要你开着浏览器。") },
    { value: "browser", label: t("需要打开网页点按钮"), hint: t("服务器里的 Chromium 按脚本自动打开网页并点击（不是 AI Agent）；要登录时仍需提供 Cookie 等登录信息。") },
    { value: "none", label: t("不需要登录"), hint: t("公开页面或公开接口，不需要任何登录信息。") }
  ]
}

function successOptions(): Array<{ value: SuccessKind; label: string; hint: string }> {
  return [
    { value: "text", label: t("出现成功文字"), hint: t("例如「签到成功」「已领取」。") },
    { value: "value", label: t("余额或积分增加"), hint: t("例如积分从 86 变成 98，或额度增加 $5。") },
    { value: "response", label: t("接口正常返回"), hint: t("例如 HTTP 200，或 JSON 里有 success 字段。") }
  ]
}

function stepLabels(): string[] {
  return [t("做什么"), t("在哪里"), t("怎么算成功"), t("生成提示词")]
}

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
  onApply,
  initialScenario = "checkin"
}: {
  onClose: () => void
  notify: Notify
  onApply?: (suggestion: PromptSuggestion) => void
  initialScenario?: string
}) {
  const start = scenarioByValue(initialScenario)
  const [step, setStep] = useState(0)
  const [scenario, setScenario] = useState(start.value)
  const [goal, setGoal] = useState(start.goal)
  const [site, setSite] = useState("")
  const [login, setLogin] = useState<LoginKind>("cookie")
  const [successKind, setSuccessKind] = useState<SuccessKind>("text")
  const [success, setSuccess] = useState(scenarioSuccessSignal(start.value))
  const [targetValue, setTargetValue] = useState("")
  const [extra, setExtra] = useState("")
  const [noBrowser, setNoBrowser] = useState(false)
  const outputRef = useRef<HTMLTextAreaElement>(null)
  const previewRef = useRef<HTMLDetailsElement>(null)
  const [cron, setCron] = useState("0 9 * * *")
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [retries, setRetries] = useState(2)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")

  const scenarioLabel = scenarioByValue(scenario).label
  const steps = stepLabels()
  const successOption = successOptions().find((item) => item.value === successKind) ?? successOptions()[0]!

  const credentialLine = () => {
    if (login === "cookie") return t("使用 Cookie 登录信息。登录信息字段：COOKIE（必填）。不要写死，从 ctx.secrets 读取；脚本在服务器上自动运行，不需要用户开着浏览器。")
    if (login === "account") return t("使用账号密码登录。登录信息字段：USERNAME、PASSWORD（必填）；脚本在服务器上自动登录，再完成动作，不需要用户开着浏览器。")
    if (login === "browser") return t("使用 browser 模式：脚本在服务器内置 Chromium 中自动打开网页并点击（不是 AI Agent，不依赖用户本机浏览器或已保存登录态）。需要登录时必须声明 COOKIE 或 STORAGE_STATE（或 USERNAME、PASSWORD）等凭证字段，并从 ctx.secrets 读取。")
    return t("不需要登录，直接访问公开页面或接口。")
  }

  const prompt = useMemo(() => {
    const parts = [
      goal.trim(),
      `登录方式：${credentialLine()}`,
      `成功判断：${successOption.label}${success.trim() ? `，具体是「${success.trim()}」` : ""}${targetValue.trim() ? `，期望拿到 ${targetValue.trim()}` : ""}。`,
      extra.trim() ? `补充说明：${extra.trim()}` : ""
    ].filter(Boolean)
    return buildGenerationPrompt({
      scenario: scenarioLabel,
      site,
      goal: parts.join("\n"),
      auth: credentialLine(),
      success,
      extra: `${extra.trim()}${extra.trim() ? "\n" : ""}运行计划：${describeCron(cron)}（时区 ${timezone}），失败自动重试 ${retries} 次。脚本只需完成站点动作并把结果写清楚，定时与重试由引擎负责。`,
      noBrowser
    })
  }, [scenarioLabel, goal, site, login, successKind, success, targetValue, extra, cron, timezone, retries, noBrowser])

  const canNext = () => {
    if (step === 0) return goal.trim().length > 0 || scenario !== "custom"
    if (step === 1) return site.trim().length > 0
    if (step === 2) return successKind === "value" || successKind === "response" || success.trim().length > 0
    return true
  }

  const next = () => {
    if (!canNext()) {
      setError(step === 1 ? t("请填写目标网站地址") : step === 2 ? t("请填写成功判断依据") : t("请说明任务目标"))
      return
    }
    setError("")
    setStep((current) => Math.min(steps.length - 1, current + 1))
  }

  const copy = async () => {
    if (!navigator.clipboard) {
      notify(t("当前环境不支持复制，请手动选择提示词"))
      return
    }
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      notify(t("提示词已复制，发给 AI 后把返回内容粘贴回来"))
    } catch {
      // 浏览器拒绝剪贴板权限时，展开并选中提示词，至少能手动复制。
      if (previewRef.current) previewRef.current.open = true
      const area = outputRef.current
      if (area) {
        area.focus()
        area.select()
      }
      notify(t("无法自动复制，已选中提示词，请按 Ctrl+C"))
    }
  }

  const exportPrompt = () => {
    const host = siteName(site) || "paopao"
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

  const proceed = () => {
    if (!onApply) return
    const host = siteName(site)
    const keyword = successKind === "text" ? success : ""
    onApply({
      name: `${host ? host + " " : ""}${scenarioLabel}`,
      cron,
      targetValue: targetValue.trim(),
      targetKeyword: keyword.trim(),
      scenario
    })
    onClose()
  }

  return (
    <Modal title={t("生成脚本提示词")} onClose={onClose} wide>
      <div className="prompt-wizard">
        <ol className="prompt-steps" aria-label={t("引导步骤")}>
          {steps.map((label, index) => (
            <li key={label} className={index === step ? "is-active" : index < step ? "is-done" : ""}>
              <span className="prompt-step-index">{index < step ? <CheckIcon /> : index + 1}</span>
              <span>{label}</span>
              {index < steps.length - 1 ? <ChevronRightIcon className="prompt-step-arrow" /> : null}
            </li>
          ))}
        </ol>

        <div className="prompt-step-body">
          {step === 0 ? (
            <section className="prompt-question">
              <h3>{t("这个任务要做什么？")}</h3>
              <p className="section-note">{t("选一个最接近的，提示词会按这个场景补全；选好后可以再改文字。")}</p>
              <ScenarioPicker
                value={scenario}
                onChange={(value) => {
                  setScenario(value)
                  const item = scenarioByValue(value)
                  setGoal(t(item.goal))
                  setSuccess(scenarioSuccessSignal(value))
                  setError("")
                  setCopied(false)
                }}
              />
              <Field label={t("具体目标")} required help={t("一句话说明每天要完成什么，越具体越好。")}>
                <textarea
                  className="textarea"
                  value={goal}
                  placeholder={t("例如：每天登录后进入会员中心签到，领取当日积分；已经签到过时不要重复提交。")}
                  onChange={(event) => { setGoal(event.target.value); setError(""); setCopied(false) }}
                />
              </Field>
            </section>
          ) : null}

          {step === 1 ? (
            <section className="prompt-question">
              <h3>{t("在哪个网站，怎么登录？")}</h3>
              <p className="section-note">{t("填首页或登录页都可以，脚本会自己寻找签到或领取入口。")}</p>
              <Field label={t("目标网站")} required help={t("完整地址，例如 https://www.example.com")}>
                <input
                  className="input"
                  value={site}
                  placeholder="https://www.example.com"
                  onChange={(event) => { setSite(event.target.value); setError(""); setCopied(false) }}
                />
              </Field>
              <div className="choice-grid choice-grid--two">
                {loginOptions().map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card" + (login === item.value ? " is-active" : "")}
                    aria-pressed={login === item.value}
                    onClick={() => { setLogin(item.value); setCopied(false) }}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
              <p className="section-note">{t("脚本都在服务器上自动运行，不需要你开着电脑或浏览器。浏览器模式由服务器里的 Chromium 按脚本自动点击，是固定程序而不是 AI Agent；每次都是全新浏览器，要登录时仍要提供 Cookie 或账号密码。")}</p>
              <label className="prompt-toggle">
                <input
                  type="checkbox"
                  checked={noBrowser}
                  onChange={(event) => { setNoBrowser(event.target.checked); setCopied(false) }}
                />
                <span>
                  <strong>{t("我的 AI 不能访问网页")}</strong>
                  <small>{t("指帮你写脚本的 AI 不能上网看页面；勾选后会少猜页面细节，并列出需要你补充的信息。不影响任务运行时服务器自动打开网页。")}</small>
                </span>
              </label>
            </section>
          ) : null}

          {step === 2 ? (
            <section className="prompt-question">
              <h3>{t("怎么判断这次成功了？")}</h3>
              <p className="section-note">{t("选一个站点上稳定出现的信号，脚本会用它区分成功、已完成和失败。")}</p>
              <div className="choice-grid choice-grid--three">
                {successOptions().map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card" + (successKind === item.value ? " is-active" : "")}
                    aria-pressed={successKind === item.value}
                    onClick={() => {
                      if (item.value !== successKind && (!success.trim() || success.trim() === scenarioSuccessSignal(scenario))) {
                        setSuccess(item.value === "value" ? t("积分余额增加") : item.value === "response" ? t("HTTP 200 且 success=true") : t("签到成功"))
                      }
                      setSuccessKind(item.value)
                      setCopied(false)
                    }}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
              <Field label={t("具体信号")} help={successKind === "value" ? t("例如积分增加到 98，或余额增加 $5。") : t("例如「签到成功」「已领取」。")}>
                <input
                  className="input"
                  value={success}
                  placeholder={successKind === "value" ? t("积分余额增加 12") : successKind === "response" ? t("HTTP 200 且 success=true") : t("签到成功")}
                  onChange={(event) => { setSuccess(event.target.value); setError(""); setCopied(false) }}
                />
              </Field>
              <Field label={t("预期目标（可选）")} help={t("完成后应该得到的值，用于结果对比。")}>
                <input
                  className="input"
                  value={targetValue}
                  placeholder={t("例如 $5 或 12 积分")}
                  onChange={(event) => { setTargetValue(event.target.value); setCopied(false) }}
                />
              </Field>
              <Field label={t("补充说明（可选）")} help={t("特殊限制、接口地址、需要绕过的验证等。")}>
                <textarea
                  className="textarea"
                  value={extra}
                  placeholder={t("例如：签到接口是 /api/daily，需要先请求 /api/login 获取 token。")}
                  onChange={(event) => { setExtra(event.target.value); setCopied(false) }}
                />
              </Field>
            </section>
          ) : null}

          {step === 3 ? (
            <section className="prompt-question">
              <h3>{t("什么时候运行？")}</h3>
              <p className="section-note">{t("运行时间和重试次数会写进提示词，并带入下一步，不需要自己填表达式。")}</p>
              <SchedulePicker cron={cron} timezone={timezone} onChange={setCron} onTimezoneChange={setTimezone} />
              <div className="retry-inline">
                <span className="retry-label">{t("失败自动重试")}</span>
                <div className="segmented segmented--sm" role="group" aria-label={t("失败重试次数")}>
                  {[0, 1, 2, 3].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={"segmented-item" + (retries === value ? " is-active" : "")}
                      aria-pressed={retries === value}
                      onClick={() => setRetries(value)}
                    >
                      {value === 0 ? t("不重试") : t("{count} 次", { count: value })}
                    </button>
                  ))}
                </div>
              </div>
              <div className="prompt-howto">
                <strong>{t("接下来这样做")}</strong>
                <ol>
                  <li>{t("点「复制提示词」，发给任意 AI（例如 OpenCode）。")}</li>
                  <li>{t("等 AI 返回两段内容：一段配置，一段代码。")}</li>
                  <li>{t("回到这里点「去粘贴结果」，整段粘贴即可自动识别。")}</li>
                </ol>
              </div>
            </section>
          ) : null}

          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>

        <div className="prompt-wizard-foot">
          <div className="prompt-wizard-nav">
            {step > 0 ? <button className="btn btn-text" type="button" onClick={() => { setStep(step - 1); setError("") }}>{t("上一步")}</button> : <button className="btn btn-text" type="button" onClick={onClose}>{t("取消")}</button>}
            {step < steps.length - 1 ? <button className="btn btn-primary" type="button" onClick={next}>{t("下一步")}</button> : null}
          </div>
          {step === steps.length - 1 && onApply ? (
            <div className="prompt-wizard-actions">
              <button className="btn btn-primary" type="button" onClick={proceed}><SparkIcon />{t("去粘贴结果")}</button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="prompt-export">
        <div className="prompt-export-head">
          <div className="prompt-export-copy">
            <strong>{t("生成的提示词")}</strong>
            <span>{t("可直接发给 AI；复制或导出都行。")}</span>
          </div>
          <div className="prompt-export-actions">
            <button className="btn btn-secondary" type="button" onClick={() => void copy()}>
              {copied ? <CheckIcon /> : <CopyIcon />}{copied ? t("已复制") : t("复制提示词")}
            </button>
            <button className="btn btn-secondary" type="button" onClick={exportPrompt}>
              <DownloadIcon />{t("导出 .md")}
            </button>
          </div>
        </div>
      </div>
      <details className="advanced prompt-preview-block" ref={previewRef}>
        <summary>{t("预览生成的提示词")}</summary>
        <textarea
          className="textarea mono prompt-output"
          ref={outputRef}
          value={prompt}
          readOnly
          aria-label={t("生成脚本提示词")}
          onFocus={(event) => event.currentTarget.select()}
        />
      </details>
    </Modal>
  )
}
