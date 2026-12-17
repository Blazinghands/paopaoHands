import { t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog } from "../components/Dialog"
import { LoginRecoveryActions } from "../components/LoginRecovery"
import { StatusLabel } from "../components/Fields"
import type { LogSource } from "../components/LogDrawer"
import { RowMenu } from "../components/RowMenu"
import { RunAllButton } from "../components/RunAllButton"
import { RunCountdown } from "../components/RunProgress"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { TaskDetailDrawer } from "../components/TaskDetailDrawer"
import type { WizardRequest } from "../components/TaskWizard"
import { PageHeader } from "../components/TopBar"
import { PencilIcon, PlayIcon, PlusIcon, SpinnerIcon } from "../icons"
import type { BatchFilter, Navigate, Notify, RunRecord, ScriptDescriptor, SecretMeta, Task } from "../types"
import { describeSchedule, formatShortTime, plainResult, taskSiteUrl } from "../utils"

type Filter = "all" | "enabled" | "disabled" | "failed"

function filters(): Array<{ value: Filter; label: string }> {
  return [
    { value: "all", label: t("全部") },
    { value: "enabled", label: t("正在使用") },
    { value: "disabled", label: t("已暂停") },
    { value: "failed", label: t("上次失败") }
  ]
}

export function TasksPage({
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
  const [scripts, setScripts] = useState<ScriptDescriptor[]>([])
  const [secrets, setSecrets] = useState<SecretMeta[]>([])
  const [runs, setRuns] = useState<RunRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")
  const [detailId, setDetailId] = useState("")
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null)

  useEffect(() => {
    let active = true
    if (tasks.length === 0) setLoading(true)
    setError("")
    Promise.all([api.tasks(), api.listScripts(), api.secrets(), api.runs(undefined, 200)])
      .then(([taskList, scriptList, secretList, runList]) => {
        if (!active) return
        setTasks(taskList)
        setDetailId((current) => (current && taskList.some((task) => task.id === current) ? current : ""))
        setScripts(scriptList)
        setSecrets(secretList)
        setRuns(runList)
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [version])

  const scriptOf = (id: string) => scripts.find((script) => script.id === id)
  const scriptName = (id: string) => scriptOf(id)?.name ?? id
  const secretName = (id: string | null) => (id ? secrets.find((secret) => secret.id === id)?.name ?? id : "—")
  const lastRun = (taskId: string) => runs.find((run) => run.taskId === taskId)

  const run = async (task: Task) => {
    setBusyId(task.id)
    try {
      const result = await api.runTask(task.id)
      if (result.runId) onOpenLog({ runId: result.runId, title: task.name })
      else notify(t("已加入运行队列"))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setBusyId("")
    }
  }

  const toggle = async (task: Task) => {
    setBusyId(task.id)
    try {
      await api.toggleTask(task.id)
      notify(task.enabled ? t("已暂停") : t("已启用"))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setBusyId("")
    }
  }

  const duplicate = async (task: Task) => {
    try {
      await api.createTask({
        name: t("{name} 副本", { name: task.name }),
        scriptId: task.scriptId,
        mode: task.mode,
        cron: task.cron,
        scheduleType: task.scheduleType ?? "cron",
        runAt: task.runAt ?? null,
        timezone: task.timezone,
        enabled: false,
        secretId: task.secretId,
        params: task.params,
        ...(task.targetValue ? { targetValue: task.targetValue } : {}),
        ...(task.targetKeyword ? { targetKeyword: task.targetKeyword } : {}),
        timeoutMs: task.timeoutMs,
        retries: task.retries,
        retryDelayMs: task.retryDelayMs,
        notify: task.notify
      })
      notify(t("已复制为新任务（暂停状态）"))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const remove = async (task: Task) => {
    setPendingDelete(null)
    try {
      await api.deleteTask(task.id)
      notify(t("已删除任务"))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const query = search.trim().toLowerCase()
  const visible = tasks.filter((task) => {
    if (filter === "enabled" && !task.enabled) return false
    if (filter === "disabled" && task.enabled) return false
    if (filter === "failed" && task.status !== "failed") return false
    if (!query) return true
    return (
      task.name.toLowerCase().includes(query) ||
      scriptName(task.scriptId).toLowerCase().includes(query) ||
      secretName(task.secretId).toLowerCase().includes(query)
    )
  })

  const enabledCount = tasks.filter((task) => task.enabled).length

  return (
    <main className="page">
      <PageHeader
        title={t("自动任务")}
        subtitle={tasks.length > 0 ? t("{total} 个任务 · {enabled} 个已启用", { total: tasks.length, enabled: enabledCount }) : t("按计划自动运行的任务")}
        search={{ value: search, onChange: setSearch, placeholder: t("搜索任务、脚本或登录信息") }}
        actions={
          <>
            <RunAllButton onRun={onBatch} busy={batchBusy} />
            <button className="btn btn-primary" type="button" onClick={() => onOpenWizard({})}><PlusIcon />{t("新建任务")}</button>
          </>
        }
      />

      <div className="filter-tabs" role="group" aria-label={t("按状态筛选")}>
        {filters().map((item) => (
          <button className="filter-tab" type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
            {item.label}
          </button>
        ))}
      </div>

      {loading ? <TableSkeleton columns={[3, 4, 2, 2]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={tasks.length === 0 ? t("还没有任务，先用一个脚本创建任务") : t("没有匹配的任务")}
          actionLabel={tasks.length === 0 ? t("新建任务") : t("清除筛选")}
          onAction={() => (tasks.length === 0 ? onOpenWizard({}) : (setSearch(""), setFilter("all")))}
        />
      ) : (
        <div className="table-wrap table-card">
          <table className="data-table data-table--tasks">
            <thead>
              <tr>
                <th scope="col">{t("任务")}</th>
                <th scope="col">{t("上次结果")}</th>
                <th scope="col">{t("运行计划")}</th>
                <th scope="col">{t("操作")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((task) => {
                const previous = lastRun(task.id)
                const resultText = previous || task.lastMessage
                  ? plainResult(previous?.message ?? task.lastMessage)
                  : t("还没有运行过")
                const status = previous?.status ?? task.status
                const failed = status === "failed"
                const runningNow = status === "running"
                return (
                  <tr key={task.id}>
                    <td className="cell-name">
                      <button className="row-link" type="button" onClick={() => setDetailId(task.id)}>{task.name}</button>
                      <span className="cell-sub">
                        <span className={"mini-dot" + (task.enabled ? " is-on" : "")} aria-hidden="true" />
                        {task.enabled ? t("使用中") : t("已暂停")} · {scriptName(task.scriptId)}
                      </span>
                    </td>
                    <td>
                      <div className="result-cell">
                        <StatusLabel status={status} />
                        {runningNow ? (
                          <RunCountdown
                            startedAt={previous?.startedAt ?? task.lastRunAt ?? new Date().toISOString()}
                            timeoutMs={previous?.timeoutMs ?? task.timeoutMs}
                            label={task.name}
                            compact
                          />
                        ) : (
                          <span className={"cell-sub result-text" + (failed ? " is-danger" : "")} title={resultText}>{resultText}</span>
                        )}
                        {failed ? (
                          <div className="run-row-recovery">
                            <LoginRecoveryActions
                              taskId={task.id}
                              taskName={task.name}
                              targetUrl={taskSiteUrl(task)}
                              notify={notify}
                              onRecovered={onRefresh}
                              onRerun={() => void run(task)}
                              small
                            />
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td className="cell-schedule">
                      <span className="cell-main">{describeSchedule(task)}</span>
                      <span className="cell-sub">{t("下次 {time}", { time: formatShortTime(task.nextRunAt) })}</span>
                    </td>
                    <td>
                      <div className="cell-actions">
                        <button
                          className="btn btn-sm btn-aurora btn-run-quiet run-cell"
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void run(task)}
                        >
                          {busyId === task.id ? <><SpinnerIcon />{t("排队中")}</> : <><PlayIcon />{t("运行")}</>}
                        </button>
                        <button className="btn btn-sm btn-secondary" type="button" onClick={() => setDetailId(task.id)}>{t("详情")}</button>
                        <button
                          className="btn btn-icon row-edit"
                          type="button"
                          aria-label={t("编辑")}
                          title={t("编辑")}
                          onClick={() => onOpenWizard({ id: task.id, initialStep: 2 })}
                        >
                          <PencilIcon />
                        </button>
                        <RowMenu
                          items={[
                            { label: t("编辑任务"), onClick: () => onOpenWizard({ id: task.id, initialStep: 2 }) },
                            { label: t("复制任务"), onClick: () => void duplicate(task) },
                            { label: task.enabled ? t("暂停任务") : t("启用任务"), onClick: () => void toggle(task) },
                            { label: t("查看运行记录"), onClick: () => navigate({ name: "runs", taskId: task.id }) },
                            { label: t("删除任务"), onClick: () => setPendingDelete(task) }
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {(() => {
        const detailTask = tasks.find((task) => task.id === detailId)
        if (!detailTask) return null
        return (
          <TaskDetailDrawer
            task={detailTask}
            onClose={() => setDetailId("")}
            onRun={() => void run(detailTask)}
            onToggle={() => void toggle(detailTask)}
            onEdit={() => { setDetailId(""); onOpenWizard({ id: detailTask.id, initialStep: 2 }) }}
            onOpenLog={(runId) => onOpenLog({ runId, title: detailTask.name })}
            onHistory={() => { setDetailId(""); navigate({ name: "runs", taskId: detailTask.id }) }}
            version={version}
            notify={notify}
            onRecovered={onRefresh}
          />
        )
      })()}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("删除任务")}
          description={t("删除「{name}」后无法恢复，已有的运行记录会保留。", { name: pendingDelete.name })}
          confirmLabel={t("删除")}
          onConfirm={() => void remove(pendingDelete)}
          onCancel={() => setPendingDelete(null)}
        />
      ) : null}
    </main>
  )
}
