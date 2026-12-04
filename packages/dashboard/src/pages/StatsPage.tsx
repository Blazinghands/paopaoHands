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

  return (
    <main className="page">
      <PageHeader
        title="执行统计"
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
          <section className="stat-hero" aria-label="完成率概览">
            <div className="stat-hero-summary">
              <div
                className="stat-ring"
                role="img"
                aria-label={"完成率 " + completion + "%"}
                style={{ background: "conic-gradient(var(--success) " + completion + "%, var(--border) 0)" }}
              >
                <div className="stat-ring-inner">
                  <strong>{completion}<span className="stat-ring-unit">%</span></strong>
                  <span>完成率</span>
                </div>
              </div>
              <div className="stat-hero-copy">
                <span className="stat-eyebrow">总体表现</span>
                <h2 className="stat-hero-title">{completed} / {stats.totalRuns} 次达成目标</h2>
                <p className="stat-hero-note">成功和今日已签到都算完成，失败不计入完成率。</p>
              </div>
            </div>
            <div className="stat-breakdown">
              <div className="stat-breakdown-row">
                <span className="stat-dot stat-dot--success" aria-hidden="true" />
                <span className="stat-breakdown-label">成功</span>
                <span className="stat-breakdown-value">{stats.successRuns}</span>
                <span className="stat-breakdown-pct">{percentOf(stats.successRuns, stats.totalRuns)}%</span>
              </div>
              <div className="stat-breakdown-row">
                <span className="stat-dot stat-dot--already" aria-hidden="true" />
                <span className="stat-breakdown-label">今日已签到</span>
                <span className="stat-breakdown-value">{stats.alreadyRuns}</span>
                <span className="stat-breakdown-pct">{percentOf(stats.alreadyRuns, stats.totalRuns)}%</span>
              </div>
              <div className="stat-breakdown-row">
                <span className="stat-dot stat-dot--failed" aria-hidden="true" />
                <span className="stat-breakdown-label">失败</span>
                <span className="stat-breakdown-value">{stats.failedRuns}</span>
                <span className="stat-breakdown-pct">{percentOf(stats.failedRuns, stats.totalRuns)}%</span>
              </div>
            </div>
          </section>

          <section className="stat-cards" aria-label="运行数据">
            <div className="stat-card">
              <span className="stat-card-label">总运行</span>
              <span className="stat-card-value">{stats.totalRuns}</span>
              <span className="stat-card-foot">全部执行记录</span>
            </div>
            <div className="stat-card stat-card--info">
              <span className="stat-card-label">今天运行</span>
              <span className="stat-card-value">{stats.todayRuns}</span>
              <span className="stat-card-foot">今天自动与手动执行</span>
            </div>
            <div className="stat-card stat-card--success">
              <span className="stat-card-label">今天成功</span>
              <span className="stat-card-value">{stats.todaySuccess + stats.todayAlready}</span>
              <span className="stat-card-foot">含今日已签到</span>
            </div>
            <div className="stat-card stat-card--danger">
              <span className="stat-card-label">失败记录</span>
              <span className="stat-card-value">{stats.failedRuns}</span>
              <span className="stat-card-foot">可到执行记录查看原因</span>
            </div>
          </section>

          <section className="stats-section">
            <div className="section-head stats-section-head">
              <div>
                <h2 className="section-title">最近 7 天执行情况</h2>
                <p className="section-note">柱子越高代表当天运行越多，颜色区分结果。</p>
              </div>
              <div className="chart-legend" aria-hidden="true">
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--success" />成功</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--already" />已签到</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--failed" />失败</span>
              </div>
            </div>
            <ActivityBars daily={stats.daily} />
          </section>

          <section className="stats-section">
            <div className="section-head stats-section-head">
              <div>
                <h2 className="section-title">各任务表现</h2>
                <p className="section-note">按运行次数排序，条形颜色对应结果分布。</p>
              </div>
            </div>
            {scripts.length === 0 ? (
              <div className="state-line">
                <span>暂无脚本运行数据</span>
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
                      <span className="task-stat-pill task-stat-pill--success">成功 {item.success}</span>
                      <span className="task-stat-pill task-stat-pill--already">已签到 {item.already}</span>
                      <span className="task-stat-pill task-stat-pill--failed">失败 {item.failed}</span>
                      <span className="task-stat-rate"><Rate value={item.completionRate} /> 完成</span>
                    </div>
                  </div>
                ))}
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
