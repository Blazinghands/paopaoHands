import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { Drawer } from "./Dialog"
import { ModeBadge, StatusLabel } from "./Fields"
import { ResultRecord } from "./ResultRecord"
import { EmptyState, ErrorState, LoadingRows } from "./States"
import { HistoryIcon, PencilIcon, PlayIcon } from "../icons"
import type { Notify, RunRecord, Task } from "../types"
import { describeCron, durationUnit, durationValue, formatShortTime, formatTime, plainGoalValue, plainResult } from "../utils"

type DetailTab = "overview" | "runs"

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
  notify: _notify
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
}) {
  const [tab, setTab] = useState<DetailTab>("overview")
  const [runs, setRuns] = useState<RunRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const latest = runs[0]

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    api.runs(task.id, 30)
      .then((list) => { if (active) setRuns(list) })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [task.id, version])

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
      <div className="detail-tabs" role="tablist" aria-label="任务详情">
        <button
          className={"detail-tab" + (tab === "overview" ? " is-active" : "")}
          type="button"
          role="tab"
          aria-selected={tab === "overview"}
          onClick={() => setTab("overview")}
        >概览</button>
        <button
          className={"detail-tab" + (tab === "runs" ? " is-active" : "")}
          type="button"
          role="tab"
          aria-selected={tab === "runs"}
          onClick={() => setTab("runs")}
        >每次的结果</button>
      </div>

      {tab === "overview" ? (
        <>
          <section className="detail-section">
            <div className="section-head">
              <h3 className="section-title">最近结果</h3>
              {latest ? (
                <button className="btn btn-text" type="button" onClick={() => onOpenLog(latest.id)}>查看完整记录</button>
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
              />
            ) : (
              <div className="state-line"><span>还没有运行记录，点下面的“运行”试一次</span></div>
            )}
          </section>

          <section className="detail-section">
            <h3 className="section-title">执行情况</h3>
            <div className="detail-grid">
              <div className="detail-stat">
                <span className="detail-stat-key">下次运行</span>
                <strong className="detail-stat-value tabular">{formatShortTime(task.nextRunAt)}</strong>
              </div>
              <div className="detail-stat">
                <span className="detail-stat-key">上次运行</span>
                <strong className="detail-stat-value tabular">{formatShortTime(task.lastRunAt)}</strong>
              </div>
              <div className="detail-stat">
                <span className="detail-stat-key">状态</span>
                <strong className="detail-stat-value"><StatusLabel status={task.status} /></strong>
              </div>
            </div>

            <details className="advanced">
              <summary>更多设置（脚本、运行计划、结果判定）</summary>
              <dl className="detail-list">
                <div className="detail-list-row"><dt>预期目标</dt><dd>{plainGoalValue(task.targetValue)}</dd></div>
                <div className="detail-list-row"><dt>成功标志</dt><dd className="mono">{task.targetKeyword || "—"}</dd></div>
                <div className="detail-list-row"><dt>失败处理</dt><dd>重试 {task.retries} 次，间隔 {Math.round((task.retryDelayMs ?? 60000) / 1000)} 秒；单次最长 {durationValue(task.timeoutMs)}<span className="unit">{durationUnit(task.timeoutMs)}</span></dd></div>
                <div className="detail-list-row"><dt>结果通知</dt><dd>{task.notify === "failure" ? "仅失败时通知" : "每次运行后通知"}</dd></div>
                <div className="detail-list-row"><dt>使用脚本</dt><dd className="mono">{task.scriptId || "—"}</dd></div>
                <div className="detail-list-row"><dt>运行方式</dt><dd><ModeBadge mode={task.mode} /></dd></div>
                <div className="detail-list-row"><dt>登录信息</dt><dd className="mono">{task.secretId || "—"}</dd></div>
                <div className="detail-list-row"><dt>运行计划</dt><dd>{describeCron(task.cron)}</dd></div>
                <div className="detail-list-row"><dt>时区</dt><dd>{task.timezone || "—"}</dd></div>
                <div className="detail-list-row"><dt>任务编号</dt><dd className="mono">{task.id}</dd></div>
                <div className="detail-list-row"><dt>最近消息</dt><dd>{plainResult(task.lastMessage)}</dd></div>
              </dl>
            </details>
          </section>
        </>
      ) : (
        <section className="detail-section">
          <div className="section-head">
            <h3 className="section-title">每次的结果</h3>
            {live ? <span className="live-badge"><span className="conn-dot" />实时</span> : <span className="field-help">最近 30 条</span>}
          </div>

          {loading && runs.length === 0 ? <LoadingRows count={4} columns={[2, 4]} /> : null}
          {error ? <ErrorState text={error} onRetry={onClose} /> : null}
          {!loading && !error && runs.length === 0 ? (
            <EmptyState text="还没有执行记录" actionLabel="运行一次" onAction={onRun} />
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
                          {run.targetValue ? <span>预期 {plainGoalValue(run.targetValue)}</span> : null}
                          {run.achievedValue ? <span>实际 {plainGoalValue(run.achievedValue)}</span> : null}
                        </span>
                      </span>
                      {typeof run.goalAchieved === "boolean" ? (
                        <span className={"timeline-status " + (run.goalAchieved ? "is-met" : "is-unmet")}>
                          {run.goalAchieved ? "目标达成" : "未达成"}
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
        <button className="btn btn-primary" type="button" onClick={onRun}><PlayIcon />运行</button>
        <button className="btn btn-secondary" type="button" onClick={onEdit}><PencilIcon />编辑</button>
        <button className="btn btn-secondary" type="button" onClick={onHistory}><HistoryIcon />查看记录</button>
        <button className="btn btn-secondary" type="button" onClick={onToggle}>{task.enabled ? "停用" : "启用"}</button>
        <button className="btn btn-secondary drawer-close" type="button" onClick={onClose}>关闭</button>
      </div>
    </Drawer>
  )
}
