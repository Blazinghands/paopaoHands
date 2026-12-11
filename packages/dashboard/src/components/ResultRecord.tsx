import { CheckIcon, CrossIcon, MinusIcon } from "../icons"
import { diagnoseFailure, evidenceLines, plainGoalValue, plainResult } from "../utils"

/**
 * 一次运行的“结果记录”：用人话说明这次发生了什么。
 * 技术字段（编号、耗时等）不放在这里，收在详情页。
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
  const diagnosis = status === "failed" || goalAchieved === false ? diagnoseFailure(message, logs) : null
  const tone = status === "failed" || goalAchieved === false
    ? "is-failed"
    : status === "already"
      ? "is-already"
      : goalAchieved === true || status === "success"
        ? "is-success"
        : ""
  const headline = status === "failed"
    ? "这次没有成功"
    : status === "already"
      ? "今天已经签到过了"
      : status === "running"
        ? "正在执行"
        : status === "success"
          ? "这次执行成功"
          : "执行结果"
  const icon = status === "failed"
    ? <CrossIcon />
    : status === "already"
      ? <MinusIcon />
      : <CheckIcon />

  return (
    <section className="result-card" aria-label="结果记录">
      <div className={"result-hero " + tone}>
        <span className="result-hero-icon" aria-hidden="true">{icon}</span>
        <div className="result-hero-copy">
          <h3>{headline}</h3>
          <p>{plainResult(message) || "这次运行没有留下文字说明，可以查看下面的关键过程。"}</p>
        </div>
      </div>

      {diagnosis ? (
        <div className="failure-note">
          <div className="failure-note-head">
            <span className="failure-note-kicker">为什么失败</span>
            <strong>{diagnosis.title}</strong>
          </div>
          <p>{diagnosis.reason}</p>
          <ol className="failure-steps">
            {diagnosis.steps.map((step, index) => (
              <li key={index}><span>{index + 1}</span>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}

      <dl className="result-facts">
        <div className="result-fact">
          <dt>这次拿到</dt>
          <dd>{plainGoalValue(achievedValue) || (status === "failed" ? "没有拿到结果" : "未记录具体结果")}</dd>
        </div>
        {targetValue ? (
          <div className="result-fact">
            <dt>原来想要</dt>
            <dd>{plainGoalValue(targetValue)}</dd>
          </div>
        ) : null}
        <div className="result-fact">
          <dt>算完成吗</dt>
          <dd className={goalAchieved === true || status === "already" ? "is-yes" : goalAchieved === false || status === "failed" ? "is-no" : ""}>
            {goalAchieved === true || status === "already"
              ? "算完成"
              : goalAchieved === false || status === "failed"
                ? "没完成"
                : "没有判定"}
          </dd>
        </div>
      </dl>

      {evidence.length > 0 ? (
        <div className="result-evidence">
          <span className="result-evidence-label">关键过程</span>
          <ul>
            {evidence.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
