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

function percentOf(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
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

  const completion = stats ? Math.round(ratePercent(stats.completionRate)) : 0
  const completed = stats ? stats.successRuns + stats.alreadyRuns : 0
  const days = stats?.daily.length || 7
  const average = stats ? (stats.totalRuns / days).toFixed(1) : "0"

  return (
    <main className="page">
      <PageHeader
        title="执行统计"
        subtitle={stats ? `最近 ${days} 天 · 记录保留 ${stats.retentionDays} 天` : "汇总每一次运行的结果"}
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
          <span>还没有运行记录，创建任务后就能看到统计</span>
          <button className="btn btn-text" type="button" onClick={() => navigate({ name: "tasks" })}>查看任务</button>
        </div>
      ) : (
        <>
          <section className="report" aria-label="完成率概览">
            <div className="report-left">
              <div
                className="stat-ring"
                role="img"
                aria-label={"完成率 " + completion + "%"}
                style={{ background: "conic-gradient(var(--accent) " + completion + "%, var(--surface-2) 0)" }}
              >
                <div className="stat-ring-inner">
                  <strong>{completion}<span className="stat-ring-unit">%</span></strong>
                  <span>完成率</span>
                </div>
              </div>
              <div className="report-copy">
                <span className="report-kicker">总体表现</span>
                <h2 className="report-title">{completed} / {stats.totalRuns} 次达成目标</h2>
                <p className="report-note">成功和「今天已签到」都算完成，失败不计入完成率。</p>
              </div>
            </div>
            <div className="report-legend" aria-label="结果分布">
              <div className="report-legend-row">
                <span className="chart-swatch chart-swatch--success" aria-hidden="true" />
                <span>成功</span>
                <b>{stats.successRuns}</b>
                <em>{percentOf(stats.successRuns, stats.totalRuns)}%</em>
              </div>
              <div className="report-legend-row">
                <span className="chart-swatch chart-swatch--already" aria-hidden="true" />
                <span>已签到</span>
                <b>{stats.alreadyRuns}</b>
                <em>{percentOf(stats.alreadyRuns, stats.totalRuns)}%</em>
              </div>
              <div className="report-legend-row">
                <span className="chart-swatch chart-swatch--failed" aria-hidden="true" />
                <span>失败</span>
                <b>{stats.failedRuns}</b>
                <em>{percentOf(stats.failedRuns, stats.totalRuns)}%</em>
              </div>
            </div>
          </section>

          <section className="metric-strip" aria-label="运行数据">
            <div className="metric">
              <span className="metric-label">总运行</span>
              <span className="metric-value">{stats.totalRuns}</span>
              <span className="metric-note">最近 {days} 天</span>
            </div>
            <div className="metric">
              <span className="metric-label">平均每天</span>
              <span className="metric-value">{average}</span>
              <span className="metric-note">次运行</span>
            </div>
            <div className="metric">
              <span className="metric-label">今天运行</span>
              <span className="metric-value">{stats.todayRuns}</span>
              <span className="metric-note">含自动与手动</span>
            </div>
            <button
              className={"metric metric--button" + (stats.failedRuns > 0 ? " metric--danger" : "")}
              type="button"
              onClick={() => navigate({ name: "runs", status: "failed" })}
            >
              <span className="metric-label">失败记录</span>
              <span className="metric-value">{stats.failedRuns}</span>
              <span className="metric-note">{stats.failedRuns > 0 ? "查看原因与修复建议" : "暂时没有失败"}</span>
            </button>
          </section>

          <section className="stats-section">
            <div className="section-head section-head--split">
              <div>
                <h2 className="section-title">最近 7 天运行分布</h2>
                <p className="section-note">悬停或聚焦某一天，查看成功、已签到和失败的精确数量。</p>
              </div>
              <div className="chart-legend" aria-hidden="true">
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--success" />成功</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--already" />已签到</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--failed" />失败</span>
              </div>
            </div>
            <ActivityBars daily={stats.daily} />
            <details className="advanced chart-data">
              <summary>查看每天的数据表</summary>
              <table className="chart-table">
                <thead>
                  <tr><th scope="col">日期</th><th scope="col">运行</th><th scope="col">成功</th><th scope="col">已签到</th><th scope="col">失败</th></tr>
                </thead>
                <tbody>
                  {stats.daily.map((day) => (
                    <tr key={day.date}>
                      <td>{day.date}</td>
                      <td>{day.total}</td>
                      <td>{day.success}</td>
                      <td>{day.already}</td>
                      <td>{day.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <section className="stats-section">
            <div className="section-head">
              <div>
                <h2 className="section-title">各脚本表现</h2>
                <p className="section-note">使用同一脚本的任务合并统计；条形长度表示结果占比，右侧是完成率。</p>
              </div>
            </div>
            {scripts.length === 0 ? (
              <div className="state-line">
                <span>暂无任务运行数据</span>
                <button className="btn btn-text" type="button" onClick={() => navigate({ name: "scripts" })}>查看脚本库</button>
              </div>
            ) : (
              <div className="task-stat-list">
                {scripts.map((item) => (
                  <div className="task-stat" key={item.scriptId}>
                    <div className="task-stat-head">
                      <span className="task-stat-name">{item.scriptName || "未命名脚本"}</span>
                      <span className="task-stat-total">{item.total} 次运行</span>
                    </div>
                    <div className="task-stat-bar" aria-hidden="true">
                      <span className="task-stat-seg task-stat-seg--success" style={{ width: percentOf(item.success, item.total) + "%" }} />
                      <span className="task-stat-seg task-stat-seg--already" style={{ width: percentOf(item.already, item.total) + "%" }} />
                      <span className="task-stat-seg task-stat-seg--failed" style={{ width: percentOf(item.failed, item.total) + "%" }} />
                    </div>
                    <div className="task-stat-foot">
                      <span className="task-stat-counts">
                        <span><i className="chart-swatch chart-swatch--success" />成功 {item.success}</span>
                        <span><i className="chart-swatch chart-swatch--already" />已签到 {item.already}</span>
                        <span><i className="chart-swatch chart-swatch--failed" />失败 {item.failed}</span>
                      </span>
                      <span className="task-stat-rate"><Rate value={item.completionRate} /> 完成</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="stats-section">
            <div className="section-head section-head--split">
              <div>
                <h2 className="section-title">记录保存</h2>
                <p className="section-note">超过保留天数的运行记录会自动清理，登录信息与任务不受影响。</p>
              </div>
            </div>
            <div className="retention-row">
              <div className="retention-item">
                <span className="retention-key">保存天数</span>
                <span className="retention-value">{stats.retentionDays}<span className="unit">天</span></span>
              </div>
              <div className="retention-item">
                <span className="retention-key">最早的一条</span>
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
