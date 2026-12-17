import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Drawer } from "./Dialog"
import { RunCountdown } from "./RunProgress"
import { DetailTabs } from "./DetailTabs"
import { StatusLabel } from "./Fields"
import { ResultRecord } from "./ResultRecord"
import { ErrorState, LoadingRows } from "./States"
import { CheckIcon, CopyIcon, DownloadIcon, RefreshIcon, SearchIcon, SpinnerIcon, TrashIcon } from "../icons"
import type { Notify, RunRecord, Task, TrialResult } from "../types"
import { durationUnit, durationValue, formatTime, taskSiteUrl } from "../utils"

export interface LogSource {
  runId?: string
  trial?: TrialResult
  title?: string
}

export function LogDrawer({
  source,
  onClose,
  notify,
  version = 0,
  live = false,
  onRerun,
  onDeleted,
  onRecovered
}: {
  source: LogSource | null
  onClose: () => void
  notify: Notify
  version?: number
  live?: boolean
  onRerun?: () => void
  onDeleted?: () => void
  onRecovered?: () => void
}) {
  const [run, setRun] = useState<RunRecord | null>(null)
  const [task, setTask] = useState<Task | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<"result" | "info" | "logs">("result")
  const [query, setQuery] = useState("")
  const [autoScroll, setAutoScroll] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const logRef = useRef<HTMLPreElement>(null)

  const runId = source?.runId
  const trial = source?.trial

  useEffect(() => {
    setQuery("")
    setError("")
    setRun(null)
    setTask(null)
    setTab("result")
    setConfirmDelete(false)
  }, [runId, trial])

  useEffect(() => {
    if (!runId) return
    let active = true
    setLoading(true)
    setError("")
    api.run(runId)
      .then((record) => { if (active) setRun(record) })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [runId, version])

  useEffect(() => {
    const taskId = run?.taskId
    if (!taskId) return
    let active = true
    api.task(taskId)
      .then((loaded) => { if (active) setTask(loaded) })
      .catch(() => undefined)
    return () => { active = false }
  }, [run?.taskId, version])

  const status = trial ? trial.status : run ? run.status : "idle"
  const logs = trial ? trial.logs : run ? run.logs : ""
  const message = trial ? trial.message : run ? run.message : ""
  const lines = query.trim()
    ? logs.split("\n").filter((line) => line.toLowerCase().includes(query.trim().toLowerCase()))
    : logs.split("\n")
  const displayLogs = query.trim() ? lines.join("\n") : logs

  useEffect(() => {
    if (autoScroll && tab === "logs" && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [displayLogs, autoScroll, tab])

  const removeRun = async () => {
    if (!run) return
    setDeleting(true)
    try {
      await api.deleteRun(run.id)
      setConfirmDelete(false)
      notify(t("已删除执行记录"))
      onDeleted?.()
      onClose()
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setDeleting(false)
    }
  }

  const copyLogs = () => {
    if (!navigator.clipboard) {
      notify(t("当前环境不支持复制"))
      return
    }
    navigator.clipboard.writeText(logs || "").then(
      () => notify(t("日志已复制")),
      () => notify(t("复制失败，请手动选择日志"))
    )
  }

  const downloadLogs = () => {
    const blob = new Blob([logs || ""], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = (trial ? "trial" : run?.taskName ?? "run") + "-" + (runId ?? "log") + ".log"
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  if (!source) return null

  const title: ReactNode = source.title ??
    (run ? run.taskName : trial ? t("试运行结果") : t("运行日志"))

  return (
    <>
    <Drawer
      title={<span className="drawer-title-row"><StatusLabel status={status} emphasis /><span>{title}</span></span>}
      className="drawer--log"
      onClose={onClose}
      wide
    >
      {error ? <ErrorState text={error} onRetry={onClose} /> : null}
      {!trial && loading && !run && !error ? <LoadingRows count={4} columns={[2, 4]} /> : null}

      {trial || run ? (
        <>
          {run ? (
            <div className="log-drawer-meta">
              {run.status === "running" ? (
                <RunCountdown startedAt={run.startedAt} timeoutMs={run.timeoutMs} label={run.taskName} />
              ) : (
                <span className="cell-muted">{t("开始于 {time}", { time: formatTime(run.startedAt) })}</span>
              )}
              {run.status === "running" ? null : (
                <button className="btn btn-text btn-danger" type="button" disabled={deleting} onClick={() => setConfirmDelete(true)}>
                  <TrashIcon />{t("删除记录")}
                </button>
              )}
            </div>
          ) : null}
          <DetailTabs
            tabs={[
              { id: "result", label: t("结果") },
              { id: "info", label: t("运行信息") },
              { id: "logs", label: t("原始日志") }
            ]}
            value={tab}
            onChange={setTab}
            label={t("运行详情")}
          />

          {tab === "result" ? (
            <ResultRecord
              targetValue={run?.targetValue}
              achievedValue={run?.achievedValue ?? trial?.achievedValue}
              goalAchieved={run?.goalAchieved ?? trial?.goalAchieved}
              message={message}
              logs={logs}
              keyword={run?.targetKeyword}
              status={trial ? trial.status : run?.status}
              recovery={run ? {
                taskId: run.taskId,
                taskName: run.taskName,
                targetUrl: taskSiteUrl(task),
                notify,
                onRecovered,
                onRerun
              } : undefined}
            />
          ) : tab === "info" ? (
            <div className="meta meta--grid">
              {run ? (
                <>
                  <div className="meta-row"><span className="meta-key">{t("任务")}</span><span className="meta-value">{run.taskName}</span></div>
                  <div className="meta-row"><span className="meta-key">{t("开始时间")}</span><span className="meta-value tabular">{formatTime(run.startedAt)}</span></div>
                  <div className="meta-row"><span className="meta-key">{t("耗时")}</span><span className="meta-value mono">{durationValue(run.durationMs)}<span className="unit">{durationUnit(run.durationMs)}</span></span></div>
                  <div className="meta-row"><span className="meta-key">{t("运行编号")}</span><span className="meta-value mono">{run.id}</span></div>
                  {run.targetKeyword ? <div className="meta-row meta-row--wide"><span className="meta-key">{t("证据关键词")}</span><span className="meta-value mono">{run.targetKeyword}</span></div> : null}
                </>
              ) : (
                <div className="meta-row"><span className="meta-key">{t("来源")}</span><span className="meta-value">{t("脚本试运行")}</span></div>
              )}
            </div>
          ) : (
            <section className="log-panel">
              <div className="log-toolbar">
                {live && runId ? <span className="live-badge"><span className="conn-dot" />{t("实时")}</span> : null}
                <label className="log-search"><SearchIcon /><input type="search" value={query} placeholder={t("搜索日志")} aria-label={t("搜索日志")} onChange={(event) => setQuery(event.target.value)} /></label>
                <button className={"btn btn-text" + (autoScroll ? " is-on" : "")} type="button" aria-pressed={autoScroll} onClick={() => setAutoScroll(!autoScroll)}>
                  <CheckIcon />{t("自动滚动")}</button>
                <button className="btn btn-text" type="button" onClick={copyLogs}><CopyIcon />{t("复制日志")}</button>
                <button className="btn btn-text" type="button" onClick={downloadLogs}><DownloadIcon />{t("下载")}</button>
                {onRerun && run ? <button className="btn btn-text" type="button" onClick={onRerun}><RefreshIcon />{t("重跑")}</button> : null}
              </div>

              <pre className="logs log-viewer" ref={logRef}><code>{displayLogs || t("（暂无日志内容）")}</code></pre>
              {query.trim() ? <p className="field-help">{t("匹配 {count} 行", { count: lines.length })}</p> : null}
            </section>
          )}
        </>
      ) : null}
    </Drawer>
    {confirmDelete && run ? (
      <ConfirmDialog
        title={t("删除这条日志")}
        description={t("确认删除这条执行记录？删除后无法恢复，相关统计也会减少。")}
        confirmLabel={deleting ? t("删除中…") : t("删除记录")}
        onConfirm={() => { if (!deleting) void removeRun() }}
        onCancel={() => { if (!deleting) setConfirmDelete(false) }}
      />
    ) : null}
    </>
  )
}

export function RunningLabel({ busy }: { busy: boolean }) {
  return busy ? <><SpinnerIcon />{t("排队中…")}</> : <><span className="play-glyph" aria-hidden="true" />{t("运行")}</>
}
