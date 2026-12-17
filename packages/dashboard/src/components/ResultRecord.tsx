import { t } from "../i18n"
import { AlertIcon, CheckIcon, CrossIcon, MinusIcon, SpinnerIcon } from "../icons"
import { LoginRecoveryActions } from "./LoginRecovery"
import type { Notify } from "../types"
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
  status,
  recovery
}: {
  targetValue?: string | null
  achievedValue?: string | null
  goalAchieved?: boolean | null
  message?: string | null
  logs?: string | null
  keyword?: string | null
  status?: string | null
  recovery?: {
    taskId: string
    taskName?: string
    targetUrl?: string | null
    notify: Notify
    onRecovered?: () => void
    onRerun?: () => void
  }
}) {
  const running = status === "running"
  const failed = status === "failed"
  const goalMissed = status === "success" && goalAchieved === false
  const evidence = evidenceLines(logs, keyword, 3)
  const diagnosis = failed ? diagnoseFailure(message, logs) : null
  const tone = running
    ? "is-running"
    : failed
      ? "is-failed"
      : status === "already"
        ? "is-already"
        : goalMissed
          ? "is-warn"
          : goalAchieved === true || status === "success"
            ? "is-success"
            : ""
  const headline = failed
    ? t("运行失败")
    : status === "already"
      ? t("今日已完成")
      : running
        ? t("正在运行")
        : status === "success"
          ? t("运行成功")
          : t("运行结果")
  const heroText = running
    ? t("脚本正在执行，完成后这里会自动更新。")
    : goalMissed
      ? t("脚本已完成操作，但没有匹配到设定的目标或成功标志，请核对下面的目标设置。")
      : status === "success" && plainGoalValue(achievedValue)
        ? t("脚本已完成操作，实际结果见下方记录。")
        : plainResult(message) || t("这次运行没有留下文字说明，可以查看下面的关键过程。")
  const icon = running
    ? <SpinnerIcon />
    : failed
      ? <CrossIcon />
      : status === "already"
        ? <MinusIcon />
        : goalMissed
          ? <AlertIcon />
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

      {failed && recovery ? (
        <div className="failure-recovery">
          <div className="failure-recovery-copy">
            <strong>{t("需要更新登录信息？")}</strong>
            <p>{t("可以前往目标网站登录，或让泡泡之手打开登录页并在你登录后自动保存账号密码和 Cookie；不同意自动获取也可以手动填写。")}</p>
          </div>
          <LoginRecoveryActions
            taskId={recovery.taskId}
            taskName={recovery.taskName}
            targetUrl={recovery.targetUrl}
            notify={recovery.notify}
            onRecovered={recovery.onRecovered}
            onRerun={recovery.onRerun}
          />
        </div>
      ) : null}

      {goalMissed ? (
        <div className="failure-note goal-note">
          <div className="failure-note-head">
            <span className="failure-note-kicker">{t("目标未匹配")}</span>
            <strong>{t("脚本执行成功，但没有核对上目标")}</strong>
          </div>
          <p>{t("预期目标和实际结果不一致，或结果中没有出现「成功标志」。这通常不是登录或脚本错误，而是目标设置写得和页面实际文案不同。")}</p>
          <ol className="failure-steps">
            <li><span>1</span>{t("核对任务里的「预期目标」和「成功标志」是否与结果一致")}</li>
            <li><span>2</span>{t("把「成功标志」改成结果里稳定出现的文字，例如「余额」")}</li>
            <li><span>3</span>{t("保存后点「重跑」即可；本次运行结果仍然有效")}</li>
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
          <dd className={running ? "" : goalAchieved === true || status === "already" ? "is-yes" : goalAchieved === false ? (goalMissed ? "is-warn" : "is-no") : status === "failed" ? "is-no" : ""}>
            {running
              ? t("执行中")
              : goalAchieved === true || status === "already"
                ? t("已达成")
                : goalAchieved === false
                  ? t("未达成")
                  : status === "failed"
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
