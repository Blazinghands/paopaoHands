import { listText, t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { Drawer } from "./Dialog"
import { DetailTabs } from "./DetailTabs"
import { ModeBadge, StatusLabel } from "./Fields"
import { ResultRecord } from "./ResultRecord"
import { EmptyState, ErrorState, LoadingRows } from "./States"
import { HistoryIcon, KeyIcon, PencilIcon, PlayIcon } from "../icons"
import { describeSecretKey } from "../secretFields"
import type { Notify, RunRecord, SecretMeta, Task } from "../types"
import { credentialExpiryInfo, describeSchedule, durationUnit, durationValue, formatShortTime, formatTime, plainGoalValue, plainResult, taskSiteUrl } from "../utils"

type DetailTab = "overview" | "settings" | "runs"

/** 运行状态映射到点标记与徽标的语调类名。 */
function toneOf(status: RunRecord["status"]): string {
  return status === "success" ? "success" : status === "failed" ? "failed" : "already"
}

export function TaskDetailDrawer({
  task,
  onClose,
  onRun,
  onToggle,
  onEdit,
  onOpenLog,
  onHistory,
  version = 0,
  live = false,
  notify,
  onRecovered
}: {
  task: Task
  onClose: () => void
  onRun: () => void
  onToggle: () => void
  onEdit: () => void
  onOpenLog: (runId: string) => void
  onHistory: () => void
  version?: number
  live?: boolean
  notify: Notify
  onRecovered?: () => void
}) {
  const [tab, setTab] = useState<DetailTab>("overview")
  const [runs, setRuns] = useState<RunRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [secret, setSecret] = useState<SecretMeta | null>(null)
  const [secretLoaded, setSecretLoaded] = useState(false)
  const latest = runs[0]

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    api.runs(task.id, 30)
      .then(async (list) => {
        const latestRun = list[0]
        if (latestRun) {
          try {
            list[0] = await api.run(latestRun.id)
          } catch {
            // 列表本身已够展示；完整日志读取失败时保留摘要。
          }
        }
        if (active) setRuns(list)
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [task.id, version])

  useEffect(() => {
    let active = true
    setSecretLoaded(false)
    setSecret(null)
    if (!task.secretId) {
      setSecretLoaded(true)
      return
    }
    api.secrets()
      .then((list) => {
        if (!active) return
        setSecret(list.find((item) => item.id === task.secretId) ?? null)
        setSecretLoaded(true)
      })
      .catch(() => { if (active) setSecretLoaded(true) })
    return () => { active = false }
  }, [task.secretId, version])

  const expiry = credentialExpiryInfo(secret?.expiresAt)
  const expiryPill = expiry.state === "expired"
    ? t("已过期")
    : expiry.state === "soon"
      ? t("即将到期")
      : expiry.state === "valid"
        ? t("有效期内")
        : t("未识别")
  const expiryText = expiry.state === "unknown"
    ? t("登录凭证过期时间：未识别到（不确定是否过期）")
    : expiry.state === "expired"
      ? t("登录凭证已于 {time} 过期", { time: expiry.expiresAtText })
      : expiry.state === "soon"
        ? t("登录凭证 {time} 到期（只剩 {days} 天）", { time: expiry.expiresAtText, days: expiry.daysLeft ?? 0 })
        : t("登录凭证 {time} 到期（还有 {days} 天）", { time: expiry.expiresAtText, days: expiry.daysLeft ?? 0 })
  const nextLoginText = expiry.state === "unknown"
    ? t("无法预估下次手动登录时间")
    : expiry.state === "expired"
      ? t("预计现在就需要重新登录")
      : expiry.state === "soon"
        ? t("建议现在重新登录")
        : t("预计下次手动登录：{time} 前后", { time: formatTime(expiry.nextLoginAt?.toISOString()) })

  return (
    <Drawer
      title={
        <span className="drawer-title-row">
          <span>{task.name}</span>
          <StatusLabel status={task.status} />
        </span>
      }
      className="drawer--detail"
      onClose={onClose}
      wide
    >
      <DetailTabs
        tabs={[
          { id: "overview", label: t("概览") },
          { id: "settings", label: t("运行设置") },
          { id: "runs", label: t("每次的结果") }
        ]}
        value={tab}
        onChange={setTab}
        label={t("任务详情")}
      />

      {tab === "overview" ? (
        <>
          <section className="detail-section">
            <div className="section-head">
              <h3 className="section-title">{t("最近结果")}</h3>
              {latest ? (
                <button className="btn btn-text" type="button" onClick={() => onOpenLog(latest.id)}>{t("查看完整记录")}</button>
              ) : null}
            </div>
            {latest ? (
              <ResultRecord
                targetValue={latest.targetValue}
                achievedValue={latest.achievedValue}
                goalAchieved={latest.goalAchieved}
                message={latest.message}
                logs={latest.logs}
                keyword={latest.targetKeyword}
                status={latest.status}
                recovery={{
                  taskId: task.id,
                  taskName: task.name,
                  targetUrl: taskSiteUrl(task),
                  notify,
                  onRecovered,
                  onRerun: onRun
                }}
              />
            ) : (
              <div className="state-line"><span>{t("还没有运行记录，点下面的“运行”试一次")}</span></div>
            )}
          </section>

          <section className="detail-section">
            <h3 className="section-title">{t("执行情况")}</h3>
            <div className="detail-grid">
              <div className="detail-stat">
                <span className="detail-stat-key">{t("下次运行")}</span>
                <strong className="detail-stat-value tabular">{formatShortTime(task.nextRunAt)}</strong>
              </div>
              <div className="detail-stat">
                <span className="detail-stat-key">{t("上次运行")}</span>
                <strong className="detail-stat-value tabular">{formatShortTime(task.lastRunAt)}</strong>
              </div>
              <div className="detail-stat">
                <span className="detail-stat-key">{t("状态")}</span>
                <strong className="detail-stat-value"><StatusLabel status={task.status} /></strong>
              </div>
            </div>
          </section>

          <section className="detail-section">
            <h3 className="section-title">{t("登录凭证")}</h3>
            {!task.secretId ? (
              <div className="state-line"><span>{t("这个任务不使用登录信息。")}</span></div>
            ) : secret ? (
              <div className={"task-cred is-" + expiry.state}>
                <div className="task-cred-head">
                  <span className="task-cred-icon" aria-hidden="true"><KeyIcon /></span>
                  <div className="task-cred-title">
                    <strong>{secret.name}</strong>
                    <span>{secret.keys.length > 0 ? t("包含：{fields}", { fields: listText(secret.keys.map((key) => describeSecretKey(key))) }) : t("还没有字段")}</span>
                  </div>
                  <span className={"cred-state-pill is-" + expiry.state}>{expiryPill}</span>
                </div>
                <div className="task-cred-grid">
                  <div className="task-cred-cell">
                    <span className="task-cred-key">{t("凭证过期时间")}</span>
                    <strong className="task-cred-value">{expiryText}</strong>
                  </div>
                  <div className="task-cred-cell">
                    <span className="task-cred-key">{t("预计下次手动登录")}</span>
                    <strong className="task-cred-value">{nextLoginText}</strong>
                  </div>
                </div>
              </div>
            ) : (
              <p className="field-help">{secretLoaded ? t("找不到对应的登录信息，可能已被删除。") : t("正在读取登录信息…")}</p>
            )}
          </section>
        </>
      ) : tab === "settings" ? (
        <>
          <section className="detail-section">
            <h3 className="section-title">{t("运行计划")}</h3>
            <div className="detail-group">
              <dl className="detail-group-body">
                <div className="detail-group-row"><dt>{t("运行计划")}</dt><dd>{describeSchedule(task)}</dd></div>
                <div className="detail-group-row"><dt>{t("时区")}</dt><dd>{task.timezone || "—"}</dd></div>
                <div className="detail-group-row"><dt>{t("下次运行")}</dt><dd className="tabular">{formatShortTime(task.nextRunAt)}</dd></div>
                <div className="detail-group-row"><dt>{t("结果通知")}</dt><dd>{task.notify === "failure" ? t("仅失败时通知") : t("每次运行后通知")}</dd></div>
                <div className="detail-group-row"><dt>{t("失败处理")}</dt><dd>{t("重试 {retries} 次，间隔 {seconds} 秒；单次最长 {duration} {unit}", { retries: task.retries, seconds: Math.round((task.retryDelayMs ?? 60000) / 1000), duration: durationValue(task.timeoutMs), unit: durationUnit(task.timeoutMs) })}</dd></div>
              </dl>
            </div>
          </section>

          <section className="detail-section">
            <h3 className="section-title">{t("执行内容")}</h3>
            <div className="detail-group">
              <dl className="detail-group-body">
                <div className="detail-group-row"><dt>{t("使用脚本")}</dt><dd className="mono">{task.scriptId || "—"}</dd></div>
                <div className="detail-group-row"><dt>{t("运行方式")}</dt><dd><ModeBadge mode={task.mode} /></dd></div>
                <div className="detail-group-row"><dt>{t("登录信息")}</dt><dd>{secret ? secret.name : task.secretId || "—"}</dd></div>
                {secret ? <div className="detail-group-row"><dt>{t("凭证过期时间")}</dt><dd className={"cred-inline is-" + expiry.state}>{expiryText}</dd></div> : null}
                <div className="detail-group-row"><dt>{t("预期目标")}</dt><dd>{plainGoalValue(task.targetValue)}</dd></div>
                <div className="detail-group-row"><dt>{t("成功标志")}</dt><dd className="mono">{task.targetKeyword || "—"}</dd></div>
              </dl>
            </div>
          </section>

          <section className="detail-section">
            <h3 className="section-title">{t("任务信息")}</h3>
            <div className="detail-group">
              <dl className="detail-group-body">
                <div className="detail-group-row"><dt>{t("任务编号")}</dt><dd className="mono">{task.id}</dd></div>
                <div className="detail-group-row"><dt>{t("最近消息")}</dt><dd>{plainResult(task.lastMessage)}</dd></div>
              </dl>
            </div>
          </section>
        </>
      ) : (
        <section className="detail-section">
          <div className="section-head">
            <h3 className="section-title">{t("每次的结果")}</h3>
            <div className="row-actions">
              {live ? <span className="live-badge"><span className="conn-dot" />{t("实时")}</span> : <span className="field-help">{t("最近 30 条")}</span>}
              <button className="btn btn-text" type="button" onClick={onHistory}><HistoryIcon />{t("全部记录")}</button>
            </div>
          </div>

          {loading && runs.length === 0 ? <LoadingRows count={4} columns={[2, 4]} /> : null}
          {error ? <ErrorState text={error} onRetry={onClose} /> : null}
          {!loading && !error && runs.length === 0 ? (
            <EmptyState text={t("还没有执行记录")} actionLabel={t("运行一次")} onAction={onRun} />
          ) : null}

          {runs.length > 0 ? (
            <ul className="timeline">
              {runs.map((run) => {
                const tone = toneOf(run.status)
                const itemTone = tone === "already" ? "is-active" : "is-" + tone
                return (
                  <li className={"timeline-item " + itemTone} key={run.id}>
                    <button className="timeline-hit" type="button" onClick={() => onOpenLog(run.id)}>
                      <span className="timeline-dot" aria-hidden="true" />
                      <span className="timeline-body">
                        <span className="timeline-title">
                          <StatusLabel status={run.status} />
                          <span>{plainResult(run.message)}</span>
                        </span>
                        <span className="timeline-meta">
                          <span className="tabular">{formatTime(run.startedAt)}</span>
                          {run.targetValue ? <span>{t("预期 {value}", { value: plainGoalValue(run.targetValue) })}</span> : null}
                          {run.achievedValue ? <span>{t("实际 {value}", { value: plainGoalValue(run.achievedValue) })}</span> : null}
                        </span>
                      </span>
                      {typeof run.goalAchieved === "boolean" ? (
                        <span className={"timeline-status " + (run.goalAchieved ? "is-met" : "is-unmet")}>
                          {run.goalAchieved ? t("目标达成") : t("未达成")}
                        </span>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </section>
      )}

      <div className="drawer-actions">
        <button className="btn btn-primary" type="button" onClick={onRun}><PlayIcon />{t("运行")}</button>
        <button className="btn btn-secondary" type="button" onClick={onEdit}><PencilIcon />{t("编辑")}</button>
        <button className="btn btn-secondary" type="button" onClick={onToggle}>{task.enabled ? t("停用") : t("启用")}</button>
      </div>
    </Drawer>
  )
}
