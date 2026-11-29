import { CheckIcon, CrossIcon, MinusIcon } from "../icons"
import { evidenceLines, plainGoalValue, plainResult } from "../utils"

/**
 * 一次运行的“结果记录”：想拿到 → 实际拿到 → 是否达成 → 证据。
 * 技术字段（编号、定时等）不放在这里，留给详情页。
 */
export function ResultRecord({
  targetValue,
  achievedValue,
  goalAchieved,
  message,
  logs,
  keyword,
  status
}: {
  targetValue?: string | null
  achievedValue?: string | null
  goalAchieved?: boolean | null
  message?: string | null
  logs?: string | null
  keyword?: string | null
  status?: string | null
}) {
  const evidence = evidenceLines(logs, keyword, 3)
  const resultTone = goalAchieved === true ? "is-met" : goalAchieved === false ? "is-unmet" : ""

  return (
    <section className="result-card" aria-label="结果记录">
      <div className="result-card-head">
        <h3 className="section-title">结果记录</h3>
        <span className="field-help">想拿到 → 实际拿到 → 是否达成</span>
      </div>
      <div className="goal-strip">
        <div className="goal-cell">
          <span className="goal-key">想拿到</span>
          <span className="goal-value">{plainGoalValue(targetValue)}</span>
        </div>
        <div className="goal-cell">
          <span className="goal-key">实际拿到</span>
          <span className="goal-value">{plainGoalValue(achievedValue)}</span>
        </div>
        <div className={"goal-cell goal-result " + resultTone}>
          <span className="goal-key">是否达成</span>
          <span className="goal-value goal-result-value">
            {goalAchieved === true ? <><CheckIcon />{status === "already" ? "今天已完成" : "已达成"}</> : goalAchieved === false ? <><CrossIcon />未达成</> : <><MinusIcon />未提供</>}
          </span>
        </div>
      </div>
      <div className="evidence">
        <span className="evidence-label">证据</span>
        <p className="evidence-text">{plainResult(message)}</p>
        {evidence.length > 0 ? (
          <ul className="evidence-lines">
            {evidence.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
