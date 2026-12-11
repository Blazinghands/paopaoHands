import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { api, errorMessage } from "../api"
import { Drawer } from "./Dialog"
import { StatusLabel } from "./Fields"
import { ResultRecord } from "./ResultRecord"
import { ErrorState, LoadingRows } from "./States"
import { CheckIcon, CopyIcon, DownloadIcon, RefreshIcon, SearchIcon, SpinnerIcon } from "../icons"
import type { Notify, RunRecord, TrialResult } from "../types"
import { durationUnit, durationValue, formatTime } from "../utils"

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
  onRerun
}: {
  source: LogSource | null
  onClose: () => void
  notify: Notify
  version?: number
  live?: boolean
  onRerun?: () => void
}) {
  const [run, setRun] = useState<RunRecord | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState("")
  const [autoScroll, setAutoScroll] = useState(true)
  const logRef = useRef<HTMLPreElement>(null)

  const runId = source?.runId
  const trial = source?.trial

  useEffect(() => {
    setQuery("")
    setError("")
    setRun(null)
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

  const status = trial ? trial.status : run ? run.status : "idle"
  const logs = trial ? trial.logs : run ? run.logs : ""
  const message = trial ? trial.message : run ? run.message : ""
  const lines = query.trim()
    ? logs.split("\n").filter((line) => line.toLowerCase().includes(query.trim().toLowerCase()))
    : logs.split("\n")
  const displayLogs = query.trim() ? lines.join("\n") : logs

  useEffect(() => {
    if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [displayLogs, autoScroll])

  const copyLogs = () => {
    if (!navigator.clipboard) {
      notify("当前环境不支持复制")
      return
    }
    navigator.clipboard.writeText(logs || "").then(
      () => notify("日志已复制"),
      () => notify("复制失败，请手动选择日志")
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
    (run ? run.taskName : trial ? "试运行结果" : "运行日志")

  return (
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
          <ResultRecord
            targetValue={run?.targetValue}
            achievedValue={run?.achievedValue ?? trial?.achievedValue}
            goalAchieved={run?.goalAchieved ?? trial?.goalAchieved}
            message={message}
            logs={logs}
            keyword={run?.targetKeyword}
            status={trial ? trial.status : run?.status}
          />

          <details className="advanced">
            <summary>运行信息（技术细节）</summary>
            <div className="meta meta--grid">
              {run ? (
                <>
                  <div className="meta-row"><span className="meta-key">任务</span><span className="meta-value">{run.taskName}</span></div>
                  <div className="meta-row"><span className="meta-key">开始时间</span><span className="meta-value tabular">{formatTime(run.startedAt)}</span></div>
                  <div className="meta-row"><span className="meta-key">耗时</span><span className="meta-value mono">{durationValue(run.durationMs)}<span className="unit">{durationUnit(run.durationMs)}</span></span></div>
                  <div className="meta-row"><span className="meta-key">运行编号</span><span className="meta-value mono">{run.id}</span></div>
                  {run.targetKeyword ? <div className="meta-row meta-row--wide"><span className="meta-key">证据关键词</span><span className="meta-value mono">{run.targetKeyword}</span></div> : null}
                </>
              ) : (
                <div className="meta-row"><span className="meta-key">来源</span><span className="meta-value">脚本试运行</span></div>
              )}
            </div>
          </details>

          <details className="advanced log-advanced" open={live ? true : undefined}>
            <summary>原始日志（排查问题时查看）</summary>
            <div className="log-toolbar">
              {live && runId ? <span className="live-badge"><span className="conn-dot" />实时</span> : null}
              <label className="log-search"><SearchIcon /><input type="search" value={query} placeholder="搜索日志" aria-label="搜索日志" onChange={(event) => setQuery(event.target.value)} /></label>
              <button className={"btn btn-text" + (autoScroll ? " is-on" : "")} type="button" aria-pressed={autoScroll} onClick={() => setAutoScroll(!autoScroll)}>
                <CheckIcon />自动滚动
              </button>
              <button className="btn btn-text" type="button" onClick={copyLogs}><CopyIcon />复制日志</button>
              <button className="btn btn-text" type="button" onClick={downloadLogs}><DownloadIcon />下载</button>
              {onRerun && run ? <button className="btn btn-text" type="button" onClick={onRerun}><RefreshIcon />重跑</button> : null}
            </div>

            <pre className="logs log-viewer" ref={logRef}><code>{displayLogs || "（暂无日志内容）"}</code></pre>
            {query.trim() ? <p className="field-help">匹配 {lines.length} 行</p> : null}
          </details>
        </>
      ) : null}
    </Drawer>
  )
}

export function RunningLabel({ busy }: { busy: boolean }) {
  return busy ? <><SpinnerIcon />排队中…</> : <><span className="play-glyph" aria-hidden="true" />运行</>
}
