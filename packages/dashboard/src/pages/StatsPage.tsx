import { t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog } from "../components/Dialog"
import { ResultDonut } from "../components/ResultDonut"
import { TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { TrendArea } from "../components/TrendArea"
import { AlertIcon, ChartIcon, ClockIcon, RefreshIcon, SparkIcon } from "../icons"
import type { DailyStat, Navigate, Notify, ScriptStat, StatsSummary } from "../types"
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
  const [confirmCleanup, setConfirmCleanup] = useState(false)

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
    setConfirmCleanup(false)
    setCleaning(true)
    try {
      const result = await api.cleanupRuns()
      notify(t("已清理 {count} 条旧记录", { count: result.deleted }))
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
  const days = stats?.daily.length || 7
  const average = stats ? (stats.totalRuns / days).toFixed(1) : "0"
  const weeklyTotal = stats ? stats.daily.reduce((sum, day) => sum + day.total, 0) : 0
  const bestDay = stats
    ? stats.daily.reduce<DailyStat | null>((best, day) => (best === null || day.total > best.total ? day : best), null)
    : null

  return (
    <main className="page">
      <PageHeader
        title={t("执行统计")}
        subtitle={stats ? t("最近 {days} 天 · 记录保留 {retention} 天", { days, retention: stats.retentionDays }) : t("汇总每一次运行的结果")}
        actions={
          <button className="btn btn-secondary" type="button" onClick={onRefresh}>
            <RefreshIcon />{t("刷新")}</button>
        }
      />

      {loading ? (
        <TableSkeleton columns={[2, 1, 1, 1]} rows={3} />
      ) : error ? (
        <div className="state-line" role="alert">
          <span>{t("统计暂不可用，请重试")}</span>
          <button className="btn btn-text" type="button" onClick={onRefresh}>{t("重试")}</button>
        </div>
      ) : !stats ? (
        <div className="state-line">
          <span>{t("还没有运行记录，创建任务后就能看到统计")}</span>
          <button className="btn btn-text" type="button" onClick={() => navigate({ name: "tasks" })}>{t("查看任务")}</button>
        </div>
      ) : (
        <>
          <section className="stat-overview" aria-label={t("完成率概览")}>
            <div className="stat-panel stat-panel--trend">
              <div className="stat-panel-head">
                <div>
                  <span className="stat-kicker">{t("最近 {days} 天", { days })}</span>
                  <h2 className="stat-panel-title">{t("共 {count} 次运行", { count: weeklyTotal })}</h2>
                </div>
                <div className="stat-panel-facts">
                  <span><b>{average}</b>{t("日均")}</span>
                  <span><b>{bestDay ? bestDay.total : 0}</b>{t("单日最高")}</span>
                  <span><b>{stats.todayRuns}</b>{t("今天")}</span>
                </div>
              </div>
              <TrendArea daily={stats.daily} />
              <div className="stat-panel-legend" aria-hidden="true">
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--success" />{t("成功")}</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--already" />{t("已签到")}</span>
                <span className="chart-legend-item"><span className="chart-swatch chart-swatch--failed" />{t("失败")}</span>
              </div>
              <details className="advanced chart-data stat-panel-data">
                <summary>{t("查看每天的数据表")}</summary>
                <table className="chart-table">
                  <thead>
                    <tr><th scope="col">{t("日期")}</th><th scope="col">{t("运行")}</th><th scope="col">{t("成功")}</th><th scope="col">{t("已签到")}</th><th scope="col">{t("失败")}</th></tr>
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
            </div>

            <div className="stat-panel stat-panel--mix">
              <div className="stat-panel-head">
                <div>
                  <span className="stat-kicker">{t("结果分布")}</span>
                  <h2 className="stat-panel-title">{t("完成 {count} 次", { count: stats.successRuns + stats.alreadyRuns })}</h2>
                </div>
              </div>
              <div className="stat-mix-body">
                <ResultDonut success={stats.successRuns} already={stats.alreadyRuns} failed={stats.failedRuns} completion={completion} />
                <div className="stat-mix-legend">
                  <div className="stat-mix-row">
                    <span className="chart-swatch chart-swatch--success" aria-hidden="true" />
                    <span>{t("成功")}</span>
                    <b>{stats.successRuns}</b>
                    <em>{percentOf(stats.successRuns, stats.totalRuns)}%</em>
                  </div>
                  <div className="stat-mix-row">
                    <span className="chart-swatch chart-swatch--already" aria-hidden="true" />
                    <span>{t("已签到")}</span>
                    <b>{stats.alreadyRuns}</b>
                    <em>{percentOf(stats.alreadyRuns, stats.totalRuns)}%</em>
                  </div>
                  <div className="stat-mix-row">
                    <span className="chart-swatch chart-swatch--failed" aria-hidden="true" />
                    <span>{t("失败")}</span>
                    <b>{stats.failedRuns}</b>
                    <em>{percentOf(stats.failedRuns, stats.totalRuns)}%</em>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="metric-grid" aria-label={t("运行数据")}>
            <div className="metric-card">
              <span className="metric-icon"><ChartIcon /></span>
              <div className="metric-body">
                <span className="metric-label">{t("总运行")}</span>
                <span className="metric-value">{stats.totalRuns}</span>
                <span className="metric-note">{t("最近 {days} 天", { days })}</span>
              </div>
            </div>
            <div className="metric-card metric-card--indigo">
              <span className="metric-icon"><ClockIcon /></span>
              <div className="metric-body">
                <span className="metric-label">{t("平均每天")}</span>
                <span className="metric-value">{average}</span>
                <span className="metric-note">{t("次运行")}</span>
              </div>
            </div>
            <div className="metric-card metric-card--amber">
              <span className="metric-icon"><SparkIcon /></span>
              <div className="metric-body">
                <span className="metric-label">{t("今天运行")}</span>
                <span className="metric-value">{stats.todayRuns}</span>
                <span className="metric-note">{t("含自动与手动")}</span>
              </div>
            </div>
            <button
              className="metric-card metric-card--danger metric-card--button"
              type="button"
              onClick={() => navigate({ name: "runs", status: "failed" })}
            >
              <span className="metric-icon"><AlertIcon /></span>
              <div className="metric-body">
                <span className="metric-label">{t("失败记录")}</span>
                <span className="metric-value">{stats.failedRuns}</span>
                <span className="metric-note">{stats.failedRuns > 0 ? t("查看原因与修复建议") : t("暂时没有失败")}</span>
              </div>
            </button>
          </section>

          <section className="stats-section">
            <div className="section-head">
              <div>
                <h2 className="section-title">{t("各脚本表现")}</h2>
                <p className="section-note">{t("使用同一脚本的任务合并统计；条形长度表示结果占比，右侧是完成率。")}</p>
              </div>
            </div>
            {scripts.length === 0 ? (
              <div className="state-line">
                <span>{t("暂无任务运行数据")}</span>
                <button className="btn btn-text" type="button" onClick={() => navigate({ name: "scripts" })}>{t("查看脚本库")}</button>
              </div>
            ) : (
              <div className="perf-grid">
                {scripts.map((item, index) => (
                  <article className="perf-card" key={item.scriptId}>
                    <div className="perf-head">
                      <span className={"perf-rank" + (index < 3 ? " is-rank-" + (index + 1) : "")} aria-hidden="true">{index + 1}</span>
                      <div className="perf-title">
                        <span className="perf-name">{item.scriptName || t("未命名脚本")}</span>
                        <span className="perf-total">{item.total === 1 ? t("1 次运行") : t("{count} 次运行", { count: item.total })}</span>
                      </div>
                      <span className="perf-rate">
                        <Rate value={item.completionRate} />
                        <span>{t("完成")}</span>
                      </span>
                    </div>
                    <div className="task-stat-bar" aria-hidden="true">
                      {item.success > 0 ? <span className="task-stat-seg task-stat-seg--success" style={{ width: percentOf(item.success, item.total) + "%" }} /> : null}
                      {item.already > 0 ? <span className="task-stat-seg task-stat-seg--already" style={{ width: percentOf(item.already, item.total) + "%" }} /> : null}
                      {item.failed > 0 ? <span className="task-stat-seg task-stat-seg--failed" style={{ width: percentOf(item.failed, item.total) + "%" }} /> : null}
                    </div>
                    <div className="task-stat-counts">
                      <span><i className="chart-swatch chart-swatch--success" />{t("成功 {count}", { count: item.success })}</span>
                      <span><i className="chart-swatch chart-swatch--already" />{t("已签到 {count}", { count: item.already })}</span>
                      <span><i className="chart-swatch chart-swatch--failed" />{t("失败 {count}", { count: item.failed })}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="stats-section">
            <div className="retention-card">
              <span className="retention-icon"><ClockIcon /></span>
              <div className="retention-copy">
                <span className="retention-title">{t("记录保存")}</span>
                <span className="retention-note">{t("超过保留天数的运行记录会自动清理，登录信息与任务不受影响。")}</span>
              </div>
              <div className="retention-facts">
                <span className="retention-item">
                  <span className="retention-key">{t("保存天数")}</span>
                  <span className="retention-value">{t("{count} 天", { count: stats.retentionDays })}</span>
                </span>
                <span className="retention-item">
                  <span className="retention-key">{t("最早的一条")}</span>
                  <span className="retention-value">{fullDate(stats.oldestRunAt)}</span>
                </span>
              </div>
              <button className="btn btn-secondary" type="button" disabled={cleaning} onClick={() => setConfirmCleanup(true)}>
                {cleaning ? t("清理中…") : t("清理旧记录")}
              </button>
            </div>
          </section>
        </>
      )}

      {confirmCleanup ? (
        <ConfirmDialog
          title={t("清理旧记录")}
          description={t("只会删除超过 {days} 天保留期的运行记录，删除后无法恢复。", { days: stats?.retentionDays ?? 0 })}
          confirmLabel={t("清理")}
          onConfirm={() => void cleanup()}
          onCancel={() => setConfirmCleanup(false)}
        />
      ) : null}
    </main>
  )
}
