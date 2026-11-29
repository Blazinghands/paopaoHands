import { useState } from "react"
import { Modal } from "./Dialog"
import { GENERATION_PROMPT, SCRIPT_SPEC } from "../scriptSpec"
import { CheckIcon, CopyIcon } from "../icons"
import type { Notify } from "../types"

/** 「获取生成提示词」：把规范交给外部 AI，面板本身不调用任何生成接口。 */
export function PromptDialog({ onClose, notify }: { onClose: () => void; notify: Notify }) {
  const [copied, setCopied] = useState(false)

  const copy = () => {
    if (!navigator.clipboard) {
      notify("当前环境不支持复制")
      return
    }
    navigator.clipboard.writeText(GENERATION_PROMPT).then(
      () => {
        setCopied(true)
        notify("提示词已复制，可粘贴给外部 AI")
      },
      () => notify("复制失败，请手动选择提示词")
    )
  }

  return (
    <Modal title="获取生成提示词" onClose={onClose} wide>
      <p className="dialog-body">把下面的提示词复制给外部 AI，让它按泡泡之手的规范生成脚本。</p>
      <section className="form-section">
        <div className="section-head">
          <h2 className="section-title">提示词</h2>
          <button className="btn btn-primary" type="button" onClick={() => void copy()}>
            {copied ? <CheckIcon /> : <CopyIcon />}{copied ? "已复制" : "复制提示词"}
          </button>
        </div>
        <textarea className="textarea mono copy-area" value={GENERATION_PROMPT} readOnly aria-label="生成脚本提示词" onFocus={(event) => event.currentTarget.select()} />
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
