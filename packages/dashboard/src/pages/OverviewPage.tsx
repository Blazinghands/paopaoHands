import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ActivityBars } from "../components/ActivityBars"
import { StatusLabel } from "../components/Fields"
import { RunAllButton } from "../components/RunAllButton"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import type { WizardRequest } from "../components/TaskWizard"
import type { LogSource } from "../components/LogDrawer"
import { AlertIcon, PlusIcon } from "../icons"
import type { BatchFilter, Navigate, Notify, RunRecord, StatsSummary, Task } from "../types"
import { formatShortTime, formatTime, isToday, plainGoalValue, plainResult } from "../utils"

export function OverviewPage({
  version,
  navigate,
  notify,
  onRefresh,
  onOpenWizard,
  onOpenLog,
  onBatch,
  batchBusy
}: {
  version: number
  navigate: Navigate
  notify: Notify
  onRefresh: () => void
  onOpenWizard: (request: WizardRequest) => void
  onOpenLog: (source: LogSource) => void
  onBatch: (filter: BatchFilter) => void
  batchBusy: boolean
}) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [runs, setRuns] = useState<RunRecord[]>([])
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.tasks(), api.runs(undefined, 100)])
      .then(([taskList, runList]) => {
        if (!active) return
        setTasks(taskList)
        setRuns(runList)
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    api.getStats()
      .then((result) => { if (active) setStats(result) })
      .catch(() => { /* 统计不可用不影响首页主体 */ })
    return () => { active = false }
  }, [version])

  const today = runs.filter((run) => isToday(run.startedAt))
  const succeeded = today.filter((run) => run.status === "success").length
  const already = today.filter((run) => run.status === "already").length
  const failed = today.filter((run) => run.status === "failed").length
  const running = tasks.filter((task) => task.status === "running").length
  const upcoming = tasks
    .filter((task) => task.enabled && task.nextRunAt)
    .map((task) => task.nextRunAt as string)
    .sort()
  const nextRun = upcoming[0] ?? null
  const recentResults = runs.filter((run) => run.status === "success" || run.status === "already").slice(0, 3)
  const failedTasks = tasks.filter((task) => task.status === "failed")

  return (
    <main className="page">
      <PageHeader
        title="首页"
        actions={
          <>
            <RunAllButton onRun={onBatch} busy={batchBusy} />
            <button className="btn btn-primary" type="button" onClick={() => onOpenWizard({})}><PlusIcon />新建任务</button>
          </>
        }
      />

      {loading ? <TableSkeleton columns={[2, 2, 1, 2]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : (
        <>
          <section className="kpi-ribbon" aria-label="今天的情况">
            <div className="kpi kpi--primary">
              <span className="kpi-label">今天成功</span>
              <span className="kpi-value kpi-value--display">{succeeded}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">今天已完成</span>
              <span className="kpi-value">{already}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">失败</span>
              <span className="kpi-value">{failed}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">正在运行</span>
              <span className="kpi-value">{running}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">下次运行</span>
              <span className="kpi-value kpi-value--time">{formatShortTime(nextRun)}</span>
            </div>
          </section>

          {failedTasks.length > 0 || failed > 0 ? (
            <div className="failure-banner" role="status">
              <span className="failure-icon"><AlertIcon /></span>
              <span>有 {failedTasks.length > 0 ? failedTasks.length + " 个任务" : failed + " 条运行"}失败，需要看一下</span>
              <button className="btn btn-text" type="button" onClick={() => navigate({ name: "runs", status: "failed" })}>查看失败记录</button>
            </div>
          ) : null}

          {stats ? (
            <>
              <section className="section-block">
                <div className="section-head">
                  <h2 className="section-title">最近 7 天执行情况</h2>
                </div>
                <ActivityBars daily={stats.daily} compact />
              </section>

              <section className="section-block">
                <div className="section-head">
                  <h2 className="section-title">最近结果</h2>
                  <button className="btn btn-text header-link" type="button" onClick={() => navigate({ name: "stats" })}>查看成绩单</button>
                </div>
                {recentResults.length === 0 ? (
                  <div className="state-line"><span>还没有结果，运行一次任务后就能看到</span></div>
                ) : (
                  <ul className="perf-list">
                    {recentResults.map((run) => (
                      <li className="perf-item" key={run.id}>
                        <div className="perf-line">
                          <span className="perf-name">{run.taskName}</span>
                          <StatusLabel status={run.status} />
                        </div>
                        <div className="cell-muted result-line">{plainResult(run.message)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}

          <section className="section-block">
            <div className="section-head">
              <h2 className="section-title">最近执行</h2>
              <button className="btn btn-text header-link" type="button" onClick={() => navigate({ name: "runs" })}>查看全部</button>
            </div>
            {runs.length === 0 ? (
              <EmptyState text="还没有执行记录" actionLabel="新建任务" onAction={() => onOpenWizard({})} />
            ) : (
              <div className="table-wrap">
                <table className="data-table data-table--overview">
                  <thead>
                    <tr>
                      <th scope="col">任务</th>
                      <th scope="col">结果</th>
                      <th scope="col">时间</th>
                      <th scope="col" aria-label="操作" />
                    </tr>
                  </thead>
                  <tbody>
                    {runs.slice(0, 8).map((run) => (
                      <tr key={run.id}>
                        <td className="cell-name">
                          <span className="cell-main">{run.taskName}</span>
                          {run.targetValue ? <span className="cell-sub">想拿到 {plainGoalValue(run.targetValue)}</span> : null}
                        </td>
                        <td>
                          <StatusLabel status={run.status} />
                          <span className="cell-main cell-muted result-line" title={plainResult(run.message)}>{plainResult(run.message)}</span>
                        </td>
                        <td className="cell-time">{formatTime(run.startedAt)}</td>
                        <td>
                          <button className="btn btn-text" type="button" onClick={() => onOpenLog({ runId: run.id, title: run.taskName })}>查看结果</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}
