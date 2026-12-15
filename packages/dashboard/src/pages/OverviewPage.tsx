import { t, uiLocale } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ActivityBars } from "../components/ActivityBars"
import { StatusLabel } from "../components/Fields"
import { RunAllButton } from "../components/RunAllButton"
import { RunCountdown } from "../components/RunProgress"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import type { WizardRequest } from "../components/TaskWizard"
import type { LogSource } from "../components/LogDrawer"
import { AlertIcon, PlusIcon } from "../icons"
import type { BatchFilter, Navigate, Notify, RunRecord, StatsSummary, Task } from "../types"
import { formatShortTime, formatTime, isToday, plainGoalValue, plainResult } from "../utils"

function todayLabel(): string {
  const now = new Date()
  return new Intl.DateTimeFormat(uiLocale(), { month: "long", day: "numeric", weekday: "short" }).format(now)
}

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
    if (tasks.length === 0) setLoading(true)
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
  const failedToday = today.filter((run) => run.status === "failed").length
  const runningTasks = tasks.filter((task) => task.status === "running")
  const running = runningTasks.length
  const enabled = tasks.filter((task) => task.enabled).length
  const upcoming = tasks
    .filter((task) => task.enabled && task.nextRunAt)
    .map((task) => task.nextRunAt as string)
    .sort()
  const nextRun = upcoming[0] ?? null
  const failedTasks = tasks.filter((task) => task.status === "failed")
  const latestFailed = runs.find((run) => run.status === "failed")
  const recent = runs.slice(0, 6)

  return (
    <main className="page">
      <PageHeader
        title={t("首页")}
        subtitle={t("{date} · {count} 个任务在运行", { date: todayLabel(), count: enabled })}
        actions={
          <>
            <RunAllButton onRun={onBatch} busy={batchBusy} />
            <button className="btn btn-primary" type="button" onClick={() => onOpenWizard({})}><PlusIcon />{t("新建任务")}</button>
          </>
        }
      />

      {loading ? <TableSkeleton columns={[2, 2, 1, 2]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : (
        <>
          <section className="kpi-ribbon" aria-label={t("今天的情况")}>
            <div className="kpi kpi--primary">
              <span className="kpi-label">{t("今天完成")}</span>
              <span className="kpi-value kpi-value--display">{succeeded + already}</span>
              <span className="kpi-note">{t("成功 {success} · 已签到 {already}", { success: succeeded, already })}</span>
            </div>
            <div className={"kpi" + (failedToday > 0 ? " kpi--alert" : "")}>
              <span className="kpi-label">{t("今天失败")}</span>
              <span className="kpi-value">{failedToday}</span>
              <span className="kpi-note">{failedToday > 0 ? t("可以查看原因并重跑") : t("今天没有失败")}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">{t("正在运行")}</span>
              <span className="kpi-value">{running}</span>
              <span className="kpi-note">{enabled} {t("个任务已启用")}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">{t("下次运行")}</span>
              <span className="kpi-value kpi-value--time">{formatShortTime(nextRun)}</span>
              <span className="kpi-note">{nextRun ? t("按运行计划自动触发") : t("还没有排定时间")}</span>
            </div>
          </section>

          {runningTasks.length > 0 ? (
            <section className="running-panel" aria-label={t("正在执行的任务")}>
              <div className="running-panel-head">
                <span className="run-progress-live"><span className="run-pulse" aria-hidden="true" />{t("实时执行")}</span>
                <h2 className="section-title">{t("{count} 个任务正在执行", { count: runningTasks.length })}</h2>
              </div>
              <div className="running-list">
                {runningTasks.map((task) => {
                  const run = runs.find((item) => item.taskId === task.id && item.status === "running")
                  return (
                    <article key={task.id} className="running-item">
                      <div className="running-item-head">
                        <strong>{task.name}</strong>
                        <span className="cell-sub">{t("正在执行的任务")}</span>
                      </div>
                      <RunCountdown
                        startedAt={run?.startedAt ?? task.lastRunAt ?? new Date().toISOString()}
                        timeoutMs={run?.timeoutMs ?? task.timeoutMs}
                        label={task.name}
                      />
                    </article>
                  )
                })}
              </div>
            </section>
          ) : null}

          {failedTasks.length > 0 || failedToday > 0 ? (
            <div className="failure-banner" role="status">
              <span className="failure-icon"><AlertIcon /></span>
              <div className="failure-copy">
                <strong>{failedTasks.length > 0 ? t("{count} 个任务上次没有成功", { count: failedTasks.length }) : t("今天有 {count} 次运行失败", { count: failedToday })}</strong>
                <span>{latestFailed ? plainResult(latestFailed.message) : t("打开失败记录查看具体原因。")}</span>
              </div>
              <button className="btn btn-text" type="button" onClick={() => navigate({ name: "runs", status: "failed" })}>{t("查看失败记录")}</button>
            </div>
          ) : null}

          {stats ? (
            <section className="section-block chart-card">
              <div className="section-head section-head--split">
                <div>
                  <h2 className="section-title">{t("最近 7 天")}</h2>
                  <p className="section-note">{t("每天运行了多少次，结果分布如何。")}</p>
                </div>
                <div className="chart-legend" aria-hidden="true">
                  <span className="chart-legend-item"><span className="chart-swatch chart-swatch--success" />{t("成功")}</span>
                  <span className="chart-legend-item"><span className="chart-swatch chart-swatch--already" />{t("已签到")}</span>
                  <span className="chart-legend-item"><span className="chart-swatch chart-swatch--failed" />{t("失败")}</span>
                </div>
              </div>
              <ActivityBars daily={stats.daily} compact />
              <button className="btn btn-text chart-link" type="button" onClick={() => navigate({ name: "stats" })}>{t("查看完整统计")}</button>
            </section>
          ) : null}

          <section className="section-block">
            <div className="section-head">
              <h2 className="section-title">{t("最近运行")}</h2>
              <button className="btn btn-text header-link" type="button" onClick={() => navigate({ name: "runs" })}>{t("查看全部")}</button>
            </div>
            {runs.length === 0 ? (
              <EmptyState text={t("还没有运行记录，创建一个任务开始")} actionLabel={t("新建任务")} onAction={() => onOpenWizard({})} />
            ) : (
              <div className="table-wrap">
                <table className="data-table data-table--overview">
                  <thead>
                    <tr>
                      <th scope="col">{t("任务")}</th>
                      <th scope="col">{t("结果")}</th>
                      <th scope="col">{t("时间")}</th>
                      <th scope="col" aria-label={t("操作")} />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((run) => (
                      <tr key={run.id} className="row-click" onClick={() => onOpenLog({ runId: run.id, title: run.taskName })}>
                        <td className="cell-name">
                          <span className="cell-main">{run.taskName}</span>
                          {run.targetValue ? <span className="cell-sub">{t("期望 {value}", { value: plainGoalValue(run.targetValue) })}</span> : null}
                        </td>
                        <td>
                          <StatusLabel status={run.status} />
                          {run.status === "running" ? (
                            <RunCountdown startedAt={run.startedAt} timeoutMs={run.timeoutMs} label={run.taskName} compact />
                          ) : (
                            <span className="cell-main cell-muted result-line" title={plainResult(run.message)}>{plainResult(run.message)}</span>
                          )}
                        </td>
                        <td className="cell-time">{formatTime(run.startedAt)}</td>
                        <td className="cell-end">
                          <span className="row-chevron" aria-hidden="true">›</span>
                          <span className="sr-only">{t("查看结果")}</span>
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
