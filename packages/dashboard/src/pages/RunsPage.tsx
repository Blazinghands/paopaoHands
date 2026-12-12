import { t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { StatusLabel } from "../components/Fields"
import type { LogSource } from "../components/LogDrawer"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { CheckIcon, CrossIcon, MinusIcon, PlayIcon, RefreshIcon } from "../icons"
import type { BatchFilter, BatchState, Navigate, Notify, RunRecord, RunStatus, Task } from "../types"
import { diagnoseFailure, durationUnit, durationValue, formatTime, plainGoalValue, plainResult } from "../utils"

type StatusFilter = "all" | RunStatus

export function RunsPage({
  version,
  taskId,
  status,
  navigate,
  notify,
  onRefresh,
  onOpenLog,
  onBatch,
  batch,
  batchBusy
}: {
  version: number
  taskId?: string
  status?: RunStatus
  navigate: Navigate
  notify: Notify
  onRefresh: () => void
  onOpenLog: (source: LogSource) => void
  onBatch: (filter: BatchFilter) => void
  batch: BatchState | null
  batchBusy: boolean
}) {
  const [runs, setRuns] = useState<RunRecord[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [taskFilter, setTaskFilter] = useState(taskId ?? "")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(status ?? "all")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => { setTaskFilter(taskId ?? "") }, [taskId])
  useEffect(() => { setStatusFilter(status ?? "all") }, [status])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.runs(undefined, 200), api.tasks()])
      .then(([runList, taskList]) => {
        if (!active) return
        setRuns(runList)
        setTasks(taskList)
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [version])

  const visible = runs.filter((run) => {
    if (taskFilter && run.taskId !== taskFilter) return false
    if (statusFilter !== "all" && run.status !== statusFilter) return false
    return true
  })

  const clear = () => { setTaskFilter(""); setStatusFilter("all") }

  const rerun = async (run: RunRecord) => {
    try {
      const result = await api.runTask(run.taskId)
      if (result.runId) onOpenLog({ runId: result.runId, title: run.taskName })
      else notify(t("已加入运行队列"))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const batchRuns = batch
    ? runs.filter((run) => batch.ids.includes(run.taskId) && new Date(run.startedAt).getTime() >= batch.at)
    : []
  const summary = {
    success: batchRuns.filter((run) => run.status === "success").length,
    already: batchRuns.filter((run) => run.status === "already").length,
    failed: batchRuns.filter((run) => run.status === "failed").length
  }

  return (
    <main className="page">
      <PageHeader
        title={t("执行记录")}
        subtitle={visible.length > 0 ? t("共 {count} 条记录 · 点任意一行查看完整过程", { count: visible.length }) : t("每一次运行的结果与证据")}
        actions={
          <button className="btn btn-secondary" type="button" disabled={batchBusy} onClick={() => onBatch("failed")}>
            <RefreshIcon />{t("重跑失败的")}</button>
        }
      />

      {batch ? (
        <div className="batch-summary" role="status">
          <span>{t("这次运行了 {count} 个任务：", { count: batch.ids.length })}</span>
          {batchRuns.length === 0 ? (
            <span className="cell-muted">{t("已排队，还在等结果…")}</span>
          ) : (
            <span className="summary-pills">
              <span className="summary-pill"><CheckIcon />{t("成功 {count}", { count: summary.success })}</span>
              <span className="summary-pill"><MinusIcon />{t("已签到 {count}", { count: summary.already })}</span>
              <span className="summary-pill"><CrossIcon />{t("失败 {count}", { count: summary.failed })}</span>
            </span>
          )}
        </div>
      ) : null}

      <div className="filters">
        <select className="select filter-select" aria-label={t("按任务筛选")} value={taskFilter} onChange={(event) => setTaskFilter(event.target.value)}>
          <option value="">{t("全部任务")}</option>
          {tasks.map((task) => <option key={task.id} value={task.id}>{task.name}</option>)}
        </select>
        <select className="select filter-select" aria-label={t("按状态筛选")} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
          <option value="all">{t("全部状态")}</option>
          <option value="success">{t("成功")}</option>
          <option value="already">{t("已签到")}</option>
          <option value="failed">{t("失败")}</option>
        </select>
        {taskFilter || statusFilter !== "all" ? (
          <button className="btn btn-text" type="button" onClick={clear}>{t("清除筛选")}</button>
        ) : null}
      </div>

      {loading ? <TableSkeleton columns={[2, 4, 2, 2]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={runs.length === 0 ? t("还没有执行记录") : t("没有匹配的记录")}
          actionLabel={runs.length === 0 ? t("查看任务") : t("清除筛选")}
          onAction={() => (runs.length === 0 ? navigate({ name: "tasks" }) : clear())}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table data-table--runs">
            <thead>
              <tr>
                <th scope="col">{t("任务")}</th>
                <th scope="col">{t("结果")}</th>
                <th scope="col">{t("时间")}</th>
                <th scope="col">{t("操作")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((run) => {
                const diagnosis = run.status === "failed" ? diagnoseFailure(run.message, run.logs) : null
                return (
                  <tr key={run.id} className="row-click" onClick={() => onOpenLog({ runId: run.id, title: run.taskName })}>
                    <td className="cell-name">
                      <span className="cell-main">{run.taskName}</span>
                      {run.targetValue ? <span className="cell-sub">{t("期望 {value}", { value: plainGoalValue(run.targetValue) })}</span> : null}
                    </td>
                    <td>
                      <div className="result-cell">
                        <span className="result-badges">
                          <StatusLabel status={run.status} />
                          {diagnosis ? <span className="failure-tag">{diagnosis.title}</span> : null}
                        </span>
                        <span className="cell-sub result-text" title={plainResult(run.message)}>{plainResult(run.message)}</span>
                      </div>
                    </td>
                    <td className="cell-time">
                      <span className="cell-main tabular">{formatTime(run.startedAt)}</span>
                      <span className="cell-sub">{durationValue(run.durationMs)}<span className="unit">{durationUnit(run.durationMs)}</span> {t("· 查看详情")}</span>
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <div className="cell-actions">
                        <button className="btn btn-text" type="button" onClick={() => onOpenLog({ runId: run.id, title: run.taskName })}>{t("查看结果")}</button>
                        <button className="btn btn-text" type="button" onClick={() => void rerun(run)}><PlayIcon />{t("重跑")}</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  )
}
