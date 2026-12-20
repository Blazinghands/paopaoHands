import type { DailyStat, ScriptStat, StatsData } from "./types";
import { esc, ratePercent } from "./format";

export interface TrendChartResult {
  svg: string;
  height: number;
  empty: boolean;
}

const TREND_MARGIN = { top: 16, right: 10, bottom: 28, left: 38 };

/** 取一个刻度不超过 4–5 个的整数上限，避免 Y 轴标签挤在一起。 */
export function niceScale(maxValue: number): { top: number; step: number } {
  const max = Math.max(1, Math.ceil(maxValue));
  if (max <= 4) return { top: 4, step: 1 };
  const rawStep = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.max(1, Math.ceil(rawStep / magnitude) * magnitude);
  return { top: step * Math.ceil(max / step), step };
}

function roundedTopRect(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, width / 2, height));
  if (r <= 0.2) return "M" + x + "," + y + " h" + width + " v" + height + " h" + -width + " Z";
  return (
    "M" + x + "," + (y + height) +
    " L" + x + "," + (y + r) +
    " Q" + x + "," + y + " " + (x + r) + "," + y +
    " L" + (x + width - r) + "," + y +
    " Q" + (x + width) + "," + y + " " + (x + width) + "," + (y + r) +
    " L" + (x + width) + "," + (y + height) + " Z"
  );
}

function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** 每日运行堆叠柱状图。固定留白 + 刻度抽样，保证标签与图形不重叠。 */
export function renderTrendChart(daily: DailyStat[], containerWidth: number): TrendChartResult {
  const count = daily.length;
  const width = Math.max(260, Math.floor(containerWidth || 640));
  const height = width < 440 ? 190 : width < 660 ? 206 : 226;
  const m = TREND_MARGIN;
  const plotW = Math.max(80, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const y0 = m.top + plotH;

  const totals = daily.map((day) => day.success + day.already + day.failed);
  const maxTotal = totals.reduce((max, value) => Math.max(max, value), 0);
  const scale = niceScale(maxTotal);
  const ticks: number[] = [];
  for (let value = 0; value <= scale.top; value += scale.step) ticks.push(value);

  const grid = ticks
    .map((value) => {
      const y = Math.round(y0 - (value / scale.top) * plotH) + 0.5;
      return (
        '<line class="trend-grid' + (value === 0 ? " trend-grid--base" : "") + '" x1="' + m.left + '" x2="' + (m.left + plotW) + '" y1="' + y + '" y2="' + y + '"/>' +
        '<text class="trend-axis-label" x="' + (m.left - 8) + '" y="' + num(y + 4) + '" text-anchor="end">' + value + "</text>"
      );
    })
    .join("");

  if (count === 0) {
    return {
      svg:
        '<svg class="trend-svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="暂无每日运行数据">' +
        grid +
        "</svg>",
      height,
      empty: true
    };
  }

  const band = plotW / count;
  const barW = Math.max(4, Math.min(20, band * 0.56));
  const maxLabels = Math.max(2, Math.floor(plotW / 48));
  // 从最后一天（今天）向前等距抽样：既保证最新一天有标签，也避免相邻标签重叠。
  const labelStep = count <= maxLabels ? 1 : Math.ceil((count - 1) / (maxLabels - 1));
  const labelMin = m.left + 17;
  const labelMax = width - 18;

  const columns: string[] = [];
  const xLabels: string[] = [];

  daily.forEach((day, index) => {
    const total = day.success + day.already + day.failed;
    const bandX = m.left + band * index;
    const x = bandX + (band - barW) / 2;
    const tipTitle = day.date;
    const tipBody =
      "运行 " + total + " 次\n成功 " + day.success + " · 已签到 " + day.already + " · 失败 " + day.failed;
    const ariaLabel = day.date + "，运行 " + total + " 次，成功 " + day.success + "，已签到 " + day.already + "，失败 " + day.failed;

    const segments: Array<{ value: number; cls: string }> = [
      { value: day.success, cls: "trend-seg--success" },
      { value: day.already, cls: "trend-seg--already" },
      { value: day.failed, cls: "trend-seg--failed" }
    ].filter((segment) => segment.value > 0);

    let cursor = y0;
    const bars: string[] = [];
    segments.forEach((segment, segmentIndex) => {
      const fullH = (segment.value / scale.top) * plotH;
      const gap = segmentIndex > 0 ? 2 : 0;
      const barH = Math.max(1.5, fullH - gap);
      const y = cursor - fullH;
      const isTop = segmentIndex === segments.length - 1;
      const d = isTop
        ? roundedTopRect(x, y, barW, barH, Math.min(4, barW / 2))
        : "M" + x + "," + y + " h" + barW + " v" + barH + " h" + -barW + " Z";
      bars.push('<path class="trend-seg ' + segment.cls + '" d="' + d + '"/>');
      cursor -= fullH;
    });

    columns.push(
      '<g class="trend-col">' +
        '<rect class="trend-band" x="' + num(bandX + 1) + '" y="' + m.top + '" width="' + num(Math.max(2, band - 2)) + '" height="' + plotH + '" rx="6"/>' +
        bars.join("") +
        '<rect class="trend-hit" x="' + num(bandX) + '" y="' + m.top + '" width="' + num(band) + '" height="' + plotH + '" fill="transparent" tabindex="0" role="img" aria-label="' +
          esc(ariaLabel) + '" data-tip-title="' + esc(tipTitle) + '" data-tip="' + esc(tipBody) + '"/>' +
        "</g>"
    );

    if (labelStep === 1 || (count - 1 - index) % labelStep === 0) {
      const dateLabel = day.date.length >= 10 ? day.date.slice(5) : day.date;
      const center = bandX + band / 2;
      const labelX = Math.min(labelMax, Math.max(labelMin, center));
      xLabels.push(
        '<text class="trend-axis-label' + (index === count - 1 ? " is-today" : "") + '" x="' + num(labelX) + '" y="' + (height - 8) + '" text-anchor="middle">' +
          esc(dateLabel) + "</text>"
      );
    }
  });

  return {
    svg:
      '<svg class="trend-svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + " " + height + '" role="group" aria-label="每日运行趋势">' +
      grid +
      columns.join("") +
      xLabels.join("") +
      "</svg>",
    height,
    empty: maxTotal === 0
  };
}

/** 结果分布环形图（成功 / 已签到 / 失败），中心显示完成率。 */
export function renderDonutSvg(stats: Pick<StatsData, "successRuns" | "alreadyRuns" | "failedRuns" | "completionRate">): string {
  const size = 168;
  const center = size / 2;
  const radius = 58;
  const stroke = 17;
  const circumference = 2 * Math.PI * radius;
  const total = stats.successRuns + stats.alreadyRuns + stats.failedRuns;
  const completion = Math.round(ratePercent(stats.completionRate));

  const segments = [
    { key: "success", label: "成功", value: stats.successRuns, cls: "donut-seg--success" },
    { key: "already", label: "已签到", value: stats.alreadyRuns, cls: "donut-seg--already" },
    { key: "failed", label: "失败", value: stats.failedRuns, cls: "donut-seg--failed" }
  ].filter((segment) => segment.value > 0);
  const activeCount = segments.length;

  let offset = 0;
  const arcs = segments
    .map((segment) => {
      const length = (segment.value / total) * circumference;
      const dash = Math.max(0.5, length - (activeCount > 1 ? 4 : 0));
      const rotation = -90 + (offset / circumference) * 360;
      offset += length;
      const share = total > 0 ? Math.round((segment.value / total) * 100) : 0;
      const tip = "运行 " + segment.value + " 次 · 占 " + share + "%";
      return (
        '<circle class="donut-seg ' + segment.cls + '" cx="' + center + '" cy="' + center + '" r="' + radius +
        '" stroke-width="' + stroke + '" stroke-dasharray="' + num(dash) + " " + num(circumference) +
        '" transform="rotate(' + num(rotation) + " " + center + " " + center + ')" tabindex="0" role="img" aria-label="' +
        esc(segment.label + " " + segment.value + " 次") + '" data-tip-title="' + esc(segment.label + " · " + segment.value + " 次") +
        '" data-tip="' + esc(tip) + '"/>'
      );
    })
    .join("");

  return (
    '<svg viewBox="0 0 ' + size + " " + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="完成率 ' + completion + '%">' +
    '<circle class="donut-track" cx="' + center + '" cy="' + center + '" r="' + radius + '" stroke-width="' + stroke + '"/>' +
    arcs +
    "</svg>"
  );
}

interface ScriptBarGroup extends ScriptStat {
  isOther?: boolean;
}

/** 脚本表现横向堆叠条。名称与数值各占独立网格列，不会压住图形。 */
export function renderScriptBars(byScript: ScriptStat[], maxRows = 6): string {
  const sorted = byScript
    .filter((item) => item.total > 0)
    .slice()
    .sort((left, right) => right.total - left.total || left.scriptName.localeCompare(right.scriptName, "zh-CN"));

  if (sorted.length === 0) {
    return '<div class="chart-empty chart-empty--inline">还没有脚本运行记录。</div>';
  }

  let rows: ScriptBarGroup[] = sorted;
  if (sorted.length > maxRows) {
    const head = sorted.slice(0, maxRows);
    const rest = sorted.slice(maxRows);
    const other: ScriptBarGroup = {
      scriptId: "__other__",
      scriptName: "其他 " + rest.length + " 个脚本",
      total: 0,
      success: 0,
      already: 0,
      failed: 0,
      successRate: 0,
      completionRate: 0,
      isOther: true
    };
    for (const item of rest) {
      other.total += item.total;
      other.success += item.success;
      other.already += item.already;
      other.failed += item.failed;
    }
    other.successRate = other.total > 0 ? other.success / other.total : 0;
    other.completionRate = other.total > 0 ? (other.success + other.already) / other.total : 0;
    rows = [...head, other];
  }

  const completionOf = (item: ScriptBarGroup): number => {
    const computed = (item.success + item.already) / item.total;
    return item.isOther || !Number.isFinite(item.completionRate) || item.completionRate === 0
      ? computed
      : ratePercent(item.completionRate) / 100;
  };

  const html = rows
    .map((item, index) => {
      const rate = Math.round(completionOf(item) * 100);
      const parts: string[] = [];
      if (item.success > 0) parts.push('<span class="task-stat-seg task-stat-seg--success" style="flex:' + item.success + ' 1 0"></span>');
      if (item.already > 0) parts.push('<span class="task-stat-seg task-stat-seg--already" style="flex:' + item.already + ' 1 0"></span>');
      if (item.failed > 0) parts.push('<span class="task-stat-seg task-stat-seg--failed" style="flex:' + item.failed + ' 1 0"></span>');
      const tip =
        "运行 " + item.total + " 次 · 完成率 " + rate + "%\n成功 " + item.success + " · 已签到 " + item.already + " · 失败 " + item.failed;
      const safeName = esc(item.scriptName);
      const rankClass = index < 3 ? " is-rank-" + (index + 1) : "";
      return (
        '<div class="perf-card" tabindex="0" data-tip-title="' + safeName + '" data-tip="' + esc(tip) + '" aria-label="' + safeName + "，" + esc(tip.replace(/\n/g, "，")) + '">' +
        '<div class="perf-head">' +
        '<span class="perf-rank' + rankClass + '">' + (index + 1) + "</span>" +
        '<span class="perf-title"><span class="perf-name" title="' + safeName + '">' + safeName + '</span><span class="perf-total">' + item.total + " 次运行</span></span>" +
        '<span class="perf-rate"><b class="rate">' + rate + '%</b><span>完成率</span></span>' +
        "</div>" +
        '<div class="task-stat-bar">' + parts.join("") + "</div>" +
        '<div class="task-stat-counts">' +
        '<span><i class="swatch swatch--success"></i>成功 ' + item.success + "</span>" +
        '<span><i class="swatch swatch--already"></i>已签到 ' + item.already + "</span>" +
        '<span><i class="swatch swatch--failed"></i>失败 ' + item.failed + "</span>" +
        "</div>" +
        "</div>"
      );
    })
    .join("");

  return '<div class="perf-grid">' + html + "</div>";
}

export function renderMiniLegend(): string {
  return (
    '<div class="legend" aria-label="图例">' +
    '<span class="legend-item"><i class="swatch swatch--success"></i>成功</span>' +
    '<span class="legend-item"><i class="swatch swatch--already"></i>已签到</span>' +
    '<span class="legend-item"><i class="swatch swatch--failed"></i>失败</span>' +
    "</div>"
  );
}

export function trendRangeText(days: number, daily: DailyStat[]): string {
  const first = daily[0]?.date;
  const last = daily[daily.length - 1]?.date;
  if (!first || !last) return "最近 " + days + " 天";
  const short = (value: string): string => (value.length >= 10 ? value.slice(5) : value);
  return short(first) + " 至 " + short(last) + " · 共 " + daily.length + " 天";
}

export function statPercentOf(part: number, total: number): string {
  if (!total) return "0%";
  return Math.round((part / total) * 100) + "%";
}

export function renderMixLegend(stats: StatsData): string {
  const rows = [
    { label: "成功", value: stats.successRuns, cls: "swatch--success" },
    { label: "已签到", value: stats.alreadyRuns, cls: "swatch--already" },
    { label: "失败", value: stats.failedRuns, cls: "swatch--failed" }
  ];
  const total = stats.successRuns + stats.alreadyRuns + stats.failedRuns;
  return (
    '<div class="mix-legend">' +
    rows
      .map(
        (row) =>
          '<div class="mix-row"><i class="swatch ' + row.cls + '"></i><span class="mix-label">' + row.label +
          '</span><b class="mix-value">' + row.value + '</b><span class="mix-pct">' + statPercentOf(row.value, total) + "</span></div>"
      )
      .join("") +
    "</div>"
  );
}
