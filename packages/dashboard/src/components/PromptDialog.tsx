import { useMemo, useState } from "react"
import { Modal } from "./Dialog"
import { Field } from "./Fields"
import { buildGenerationPrompt, SCRIPT_SPEC } from "../scriptSpec"
import { CheckIcon, CopyIcon, SparkIcon } from "../icons"
import type { Notify } from "../types"

/** 「获取生成提示词」：先填任务信息，再生成一段自包含提示词交给外部 AI。 */
export function PromptDialog({ onClose, notify }: { onClose: () => void; notify: Notify }) {
  const [site, setSite] = useState("")
  const [goal, setGoal] = useState("")
  const [auth, setAuth] = useState("")
  const [success, setSuccess] = useState("")
  const [extra, setExtra] = useState("")
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")

  const prompt = useMemo(
    () => buildGenerationPrompt({ site, goal, auth, success, extra }),
    [site, goal, auth, success, extra]
  )

  const copy = () => {
    if (!site.trim() || !goal.trim()) {
      setError("请至少填写目标网站和任务目标，生成的提示词才有用")
      return
    }
    if (!navigator.clipboard) {
      notify("当前环境不支持复制")
      return
    }
    setError("")
    navigator.clipboard.writeText(prompt).then(
      () => {
        setCopied(true)
        notify("提示词已复制，可粘贴给外部 AI")
      },
      () => notify("复制失败，请手动选择提示词")
    )
  }

  return (
    <Modal title="获取生成提示词" onClose={onClose} wide>
      <p className="dialog-body">
        先说明你要做什么，面板会把任务信息和脚本规范合成一段提示词。把它交给外部 AI，再把生成的代码粘贴回「粘贴脚本」。
      </p>

      <section className="form-section prompt-form">
        <h2 className="section-title">任务信息</h2>
        <p className="section-note">填得越具体，生成的脚本越接近可用；不确定的内容可以留空，让 AI 自己判断。</p>
        <div className="form-grid">
          <Field label="目标网站" required help="签到所在的站点首页或登录页。">
            <input
              className="input"
              value={site}
              placeholder="例如：https://www.example.com"
              onChange={(event) => { setSite(event.target.value); setError(""); setCopied(false) }}
            />
          </Field>
          <Field label="成功标志" help="页面上稳定出现的结果文案，或余额增加这类可验证变化。">
            <input
              className="input"
              value={success}
              placeholder="例如：页面出现「签到成功」；或积分余额增加"
              onChange={(event) => { setSuccess(event.target.value); setCopied(false) }}
            />
          </Field>
        </div>
        <Field label="任务目标" required help="每天要完成的动作，以及完成后应该拿到什么。">
          <textarea
            className="textarea"
            value={goal}
            placeholder="例如：每天登录后进入会员中心签到，领取当日积分；已经签到过时不要重复提交。"
            onChange={(event) => { setGoal(event.target.value); setError(""); setCopied(false) }}
          />
        </Field>
        <Field label="登录方式与凭证" help="需要登录时写清楚：用账号密码、Cookie，还是浏览器里已有登录态。">
          <textarea
            className="textarea"
            value={auth}
            placeholder="例如：使用账号密码登录，登录页 /wp-login.php；凭证字段用 USERNAME 和 PASSWORD。不需要登录则填「无需登录」。"
            onChange={(event) => { setAuth(event.target.value); setCopied(false) }}
          />
        </Field>
        <Field label="补充说明" help="可选：特殊限制、接口地址、页面路径等。">
          <textarea
            className="textarea"
            value={extra}
            placeholder="例如：签到接口是 /wp-admin/admin-ajax.php，action=checkin；站点有 Cloudflare，需要浏览器模式。"
            onChange={(event) => { setExtra(event.target.value); setCopied(false) }}
          />
        </Field>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </section>

      <section className="form-section">
        <div className="section-head">
          <h2 className="section-title">生成的提示词</h2>
          <button className="btn btn-primary" type="button" onClick={() => void copy()}>
            {copied ? <CheckIcon /> : <CopyIcon />}{copied ? "已复制" : "复制提示词"}
          </button>
        </div>
        <p className="section-note"><SparkIcon /> 已包含脚本规范和输出要求；直接整段复制即可。</p>
        <textarea
          className="textarea mono copy-area prompt-output"
          value={prompt}
          readOnly
          aria-label="生成脚本提示词"
          onFocus={(event) => event.currentTarget.select()}
        />
      </section>

      <details className="advanced prompt-spec">
        <summary>查看完整脚本规范</summary>
        <pre className="logs spec-block"><code>{SCRIPT_SPEC}</code></pre>
      </details>

      <div className="dialog-actions">
        <button className="btn btn-text" type="button" onClick={onClose}>关闭</button>
      </div>
    </Modal>
  )
}
