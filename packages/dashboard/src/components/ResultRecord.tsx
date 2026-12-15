import { t } from "../i18n"
import { CheckIcon, CrossIcon, MinusIcon, SpinnerIcon } from "../icons"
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
  const running = status === "running"
  const evidence = evidenceLines(logs, keyword, 3)
  const diagnosis = !running && (status === "failed" || goalAchieved === false) ? diagnoseFailure(message, logs) : null
  const tone = running
    ? "is-running"
    : status === "failed" || goalAchieved === false
      ? "is-failed"
      : status === "already"
        ? "is-already"
        : goalAchieved === true || status === "success"
          ? "is-success"
          : ""
  const headline = status === "failed"
    ? t("运行失败")
    : status === "already"
      ? t("今日已完成")
      : status === "running"
        ? t("正在运行")
        : status === "success"
          ? t("运行成功")
          : t("运行结果")
  const heroText = running
    ? t("脚本正在执行，完成后这里会自动更新。")
    : status === "success" && plainGoalValue(achievedValue)
      ? t("脚本已完成操作，实际结果见下方记录。")
      : plainResult(message) || t("这次运行没有留下文字说明，可以查看下面的关键过程。")
  const icon = running
    ? <SpinnerIcon />
    : status === "failed"
      ? <CrossIcon />
      : status === "already"
        ? <MinusIcon />
        : <CheckIcon />

  return (
    <section className="result-card" aria-label={t("结果记录")}>
      <div className={"result-hero " + tone}>
        <span className="result-hero-icon" aria-hidden="true">{icon}</span>
        <div className="result-hero-copy">
          <h3>{headline}</h3>
          <p>{heroText}</p>
        </div>
      </div>

      {diagnosis ? (
        <div className="failure-note">
          <div className="failure-note-head">
            <span className="failure-note-kicker">{t("失败原因")}</span>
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
          <dt>{t("实际结果")}</dt>
          <dd>{running ? t("执行中") : plainGoalValue(achievedValue) || (status === "failed" ? t("没有拿到结果") : t("未记录具体结果"))}</dd>
        </div>
        {targetValue ? (
          <div className="result-fact">
            <dt>{t("预期目标")}</dt>
            <dd>{plainGoalValue(targetValue)}</dd>
          </div>
        ) : null}
        <div className="result-fact">
          <dt>{t("达成情况")}</dt>
          <dd className={running ? "" : goalAchieved === true || status === "already" ? "is-yes" : goalAchieved === false || status === "failed" ? "is-no" : ""}>
            {running
              ? t("执行中")
              : goalAchieved === true || status === "already"
                ? t("已达成")
                : goalAchieved === false || status === "failed"
                  ? t("未达成")
                  : t("未判定")}
          </dd>
        </div>
      </dl>

      {evidence.length > 0 ? (
        <div className="result-evidence">
          <span className="result-evidence-label">{t("关键过程")}</span>
          <ul>
            {evidence.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
