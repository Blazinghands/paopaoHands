import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { Drawer } from "../components/Dialog"
import { StatusLabel } from "../components/Fields"
import type { LogSource } from "../components/LogDrawer"
import { RowMenu } from "../components/RowMenu"
import { RunAllButton } from "../components/RunAllButton"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { TaskDetailDrawer } from "../components/TaskDetailDrawer"
import type { WizardRequest } from "../components/TaskWizard"
import { PageHeader } from "../components/TopBar"
import { PencilIcon, PlayIcon, PlusIcon, SpinnerIcon } from "../icons"
import type { BatchFilter, Navigate, Notify, RunRecord, ScriptDescriptor, SecretMeta, Task } from "../types"
import { formatShortTime, plainResult } from "../utils"

type Filter = "all" | "enabled" | "disabled" | "failed"

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "enabled", label: "正在使用" },
  { value: "disabled", label: "已暂停" },
  { value: "failed", label: "失败" }
]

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

  useEffect(() => {
    let active = true
    setLoading(true)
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
      else notify("已加入运行队列")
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
      notify(task.enabled ? "已停用" : "已启用")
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
        name: task.name + " 副本",
        scriptId: task.scriptId,
        mode: task.mode,
        cron: task.cron,
        timezone: task.timezone,
        enabled: false,
        secretId: task.secretId,
        params: task.params,
        ...(task.targetValue ? { targetValue: task.targetValue } : {}),
        ...(task.targetKeyword ? { targetKeyword: task.targetKeyword } : {}),
        timeoutMs: task.timeoutMs,
        retries: task.retries,
        notify: task.notify
      })
      notify("已复制为新任务（停用状态）")
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const remove = async (task: Task) => {
    try {
      await api.deleteTask(task.id)
      notify("已删除任务")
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

  return (
    <main className="page">
      <PageHeader
        title="自动任务"
        search={{ value: search, onChange: setSearch, placeholder: "搜索任务名称" }}
        actions={
          <>
            <RunAllButton onRun={onBatch} busy={batchBusy} />
            <button className="btn btn-primary" type="button" onClick={() => onOpenWizard({})}><PlusIcon />新建任务</button>
          </>
        }
      />

      <div className="filter-tabs" role="group" aria-label="按状态筛选">
        {FILTERS.map((item) => (
          <button className="filter-tab" type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
            {item.label}
          </button>
        ))}
      </div>

      {loading ? <TableSkeleton columns={[3, 3, 1, 3]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={tasks.length === 0 ? "暂无任务，先用一个脚本创建任务" : "没有匹配的任务"}
          actionLabel={tasks.length === 0 ? "新建任务" : "清除筛选"}
          onAction={() => (tasks.length === 0 ? onOpenWizard({}) : (setSearch(""), setFilter("all")))}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table data-table--tasks">
            <thead>
              <tr>
                <th scope="col">任务</th>
                <th scope="col">最近结果</th>
                <th scope="col">下次运行</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((task) => {
                const previous = lastRun(task.id)
                const resultText = previous || task.lastMessage
                  ? plainResult(previous?.message ?? task.lastMessage)
                  : "还没有运行过"
                return (
                  <tr key={task.id}>
                    <td className="cell-name">
                      <button className="row-link" type="button" onClick={() => setDetailId(task.id)}>{task.name}</button>
                      <span className="cell-sub">
                        {task.enabled ? "正在使用" : "已暂停"}
                        {(() => {
                          const raw = task.params?.pageUrl ?? task.params?.link
                          const url = typeof raw === "string" && /^https?:\/\//i.test(raw) ? raw : ""
                          return url ? <> · <a className="cell-link" href={url} target="_blank" rel="noopener noreferrer">查看网站</a></> : null
                        })()}
                      </span>
                    </td>
                    <td>
                      <StatusLabel status={previous?.status ?? task.status} />
                      <span className="cell-main cell-muted result-line" title={resultText}>{resultText}</span>
                    </td>
                    <td className="cell-time">{formatShortTime(task.nextRunAt)}</td>
                    <td>
                      <div className="cell-actions">
                        <button
                          className="btn btn-text run-cell"
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void run(task)}
                        >
                          {busyId === task.id ? <><SpinnerIcon />排队中…</> : <><PlayIcon />运行</>}
                        </button>
                        <button className="btn btn-text task-open" type="button" onClick={() => setDetailId(task.id)}>详情</button>
                        <button className="btn btn-text" type="button" onClick={() => {
                          if (previous) onOpenLog({ runId: previous.id, title: task.name })
                          else navigate({ name: "runs", taskId: task.id })
                        }}>查看结果</button>
                        <button
                          className="btn btn-icon row-action"
                          type="button"
                          aria-label="编辑"
                          title="编辑"
                          onClick={() => onOpenWizard({ id: task.id, initialStep: 2 })}
                        >
                          <PencilIcon />
                        </button>
                        <RowMenu
                          items={[
                            { label: "复制任务", onClick: () => void duplicate(task) },
                            { label: task.enabled ? "停用" : "启用", onClick: () => void toggle(task) },
                            { label: "删除任务", onClick: () => void remove(task) },
                            { label: "查看记录", onClick: () => navigate({ name: "runs", taskId: task.id }) }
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
          />
        )
      })()}
    </main>
  )
}
