import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ActivityBars } from "../components/ActivityBars"
import { TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { RefreshIcon } from "../icons"
import type { Navigate, Notify, ScriptStat, StatsSummary } from "../types"
import { formatTime, ratePercent } from "../utils"

function Rate({ value }: { value: number }) {
  return <span className="rate">{Math.round(ratePercent(value))}<span className="unit">%</span></span>
}

function fullDate(iso: string | null): string {
  if (!iso) return "—"
  return formatTime(iso).slice(0, 10)
}

export function StatsPage({
  version,
  navigate,
  notify,
  onRefresh
}: {
  version: number
  navigate: Navigate
  notify: Notify
  onRefresh: () => void
}) {
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [cleaning, setCleaning] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    api.getStats()
      .then((result) => { if (active) setStats(result) })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [version])

  const cleanup = async () => {
    setCleaning(true)
    try {
      const result = await api.cleanupRuns()
      notify("已清理 " + result.deleted + " 条旧记录")
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setCleaning(false)
    }
  }

  const scripts: ScriptStat[] = stats
    ? [...stats.byScript].sort((left, right) => right.total - left.total)
    : []

  return (
    <main className="page">
      <PageHeader
        title="成绩单"
        actions={
          <button className="btn btn-secondary" type="button" onClick={onRefresh}>
            <RefreshIcon />刷新
          </button>
        }
      />

      {loading ? (
        <TableSkeleton columns={[2, 1, 1, 1]} rows={3} />
      ) : error ? (
        <div className="state-line" role="alert">
          <span>统计暂不可用，请重试</span>
          <button className="btn btn-text" type="button" onClick={onRefresh}>重试</button>
        </div>
      ) : !stats ? (
        <div className="state-line">
          <span>暂无运行记录，创建任务后即可查看统计</span>
          <button className="btn btn-text" type="button" onClick={() => navigate({ name: "tasks" })}>查看任务</button>
        </div>
      ) : (
        <>
          <section className="kpi-ribbon kpi-ribbon--four" aria-label="运行概览">
            <div className="kpi kpi--primary">
              <span className="kpi-label">总次数</span>
              <span className="kpi-value kpi-value--display">{stats.totalRuns}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">成功比例</span>
              <span className="kpi-value"><Rate value={stats.successRate} /></span>
            </div>
            <div className="kpi">
              <span className="kpi-label">今天运行</span>
              <span className="kpi-value">{stats.todayRuns}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">今天成功</span>
              <span className="kpi-value">{stats.todaySuccess}</span>
            </div>
          </section>

          <section className="stats-section">
            <div className="section-head stats-section-head">
              <h2 className="section-title">最近 7 天执行情况</h2>
            </div>
            <ActivityBars daily={stats.daily} />
          </section>

          <section className="stats-section">
            <div className="section-head stats-section-head">
              <h2 className="section-title">各任务表现</h2>
            </div>
            {scripts.length === 0 ? (
              <div className="state-line">
                <span>暂无脚本运行数据</span>
                <button className="btn btn-text" type="button" onClick={() => navigate({ name: "scripts" })}>查看脚本库</button>
              </div>
            ) : (
              <div className="table-wrap perf-table-wrap">
                <table className="perf-table">
                  <thead>
                    <tr>
                      <th scope="col">脚本</th>
                      <th scope="col" className="cell-num">运行</th>
                      <th scope="col" className="cell-num">成功</th>
                      <th scope="col" className="cell-num">失败</th>
                      <th scope="col" className="cell-num">已完成</th>
                      <th scope="col">完成度</th>
                      <th scope="col" className="cell-num">成功率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scripts.map((item) => (
                      <tr key={item.scriptId}>
                        <td className="cell-name"><span className="cell-main">{item.scriptName || "未命名脚本"}</span></td>
                        <td className="cell-num">{item.total}</td>
                        <td className="cell-num">{item.success}</td>
                        <td className="cell-num is-failed">{item.failed}</td>
                        <td className="cell-num">{item.already}</td>
                        <td>
                          <div className="progress-cell">
                            <span className="progress">
                              <span className="progress-fill" style={{ width: ratePercent(item.completionRate) + "%" }} />
                            </span>
                            <span className="progress-pct"><Rate value={item.completionRate} /></span>
                          </div>
                        </td>
                        <td className="cell-num"><Rate value={item.successRate} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="stats-section">
            <div className="section-head stats-section-head">
              <h2 className="section-title">记录保存</h2>
            </div>
            <div className="retention-row">
              <div className="retention-item">
                <span className="retention-key">保存天数</span>
                <span className="retention-value">{stats.retentionDays}<span className="unit">天</span></span>
              </div>
              <div className="retention-item">
                <span className="retention-key">最早的一次</span>
                <span className="retention-value">{fullDate(stats.oldestRunAt)}</span>
              </div>
              <button className="btn btn-secondary" type="button" disabled={cleaning} onClick={() => void cleanup()}>
                {cleaning ? "清理中…" : "清理旧记录"}
              </button>
            </div>
          </section>
        </>
      )}
    </main>
  )
}
