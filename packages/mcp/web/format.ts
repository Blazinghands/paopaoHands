export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}

export function asNumber(value: unknown, fallback = 0): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function esc(value: unknown): string {
  return asString(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 后端 completionRate 可能是 0–1 或 0–100，统一成 0–100。 */
export function ratePercent(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  const scaled = value >= 0 && value <= 1 ? value * 100 : value;
  return clamp(scaled, 0, 100);
}

export function percentText(value: unknown): string {
  return Math.round(ratePercent(value)) + "%";
}

export function formatCount(value: unknown): string {
  const number = asNumber(value);
  return new Intl.NumberFormat("zh-CN").format(number);
}

export function durationText(ms: unknown): string {
  const value = asNumber(ms);
  if (value <= 0) return "—";
  if (value < 1000) return Math.round(value) + " ms";
  if (value < 60_000) return (value / 1000).toFixed(value < 10_000 ? 1 : 0) + " 秒";
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return seconds > 0 ? minutes + " 分 " + seconds + " 秒" : minutes + " 分钟";
}

function safeTimeZone(timeZone?: string | null): string | undefined {
  const zone = asString(timeZone).trim();
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("zh-CN", { timeZone: zone }).format(new Date());
    return zone;
  } catch {
    return undefined;
  }
}

function dayKey(value: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(value);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  }
}

export function formatDateTime(iso: unknown, timeZone?: string | null): string {
  const raw = asString(iso);
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const zone = safeTimeZone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const pick = (type: string): string => parts.find((part) => part.type === type)?.value || "";
    const hour = pick("hour") === "24" ? "00" : pick("hour");
    return pick("year") + "-" + pick("month") + "-" + pick("day") + " " + hour + ":" + pick("minute");
  } catch {
    return raw.replace("T", " ").slice(0, 16);
  }
}

export function formatShortDateTime(iso: unknown, timeZone?: string | null): string {
  const full = formatDateTime(iso, timeZone);
  if (full === "—" || full.length < 16 || !/^\d{4}-/.test(full)) return full;
  return full.slice(5);
}

export function formatClock(iso: unknown, timeZone?: string | null): string {
  const full = formatDateTime(iso, timeZone);
  if (full === "—" || full.length < 16 || !/^\d{4}-/.test(full)) return full;
  return full.slice(11);
}

export function formatRelative(iso: unknown): string {
  const raw = asString(iso);
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const diff = Date.now() - date.getTime();
  if (diff < 0) return formatShortDateTime(raw);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + " 分钟前";
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + " 小时前";
  if (diff < 2 * 86_400_000) return "昨天";
  return formatShortDateTime(raw);
}

/** 下次运行：今天 / 明天 / 具体日期，全部按任务时区显示。 */
export function formatNextRun(iso: unknown, timeZone?: string | null): string {
  const raw = asString(iso);
  if (!raw) return "暂无排期";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const zone = safeTimeZone(timeZone);
  const now = new Date();
  const clock = formatClock(raw, zone);
  const key = dayKey(date, zone);
  if (key === dayKey(now, zone)) return "今天 " + clock;
  if (key === dayKey(new Date(now.getTime() + 86_400_000), zone)) return "明天 " + clock;
  return formatShortDateTime(raw, zone);
}

export interface StatusInfo {
  label: string;
  tone: "success" | "already" | "failed" | "running" | "queued" | "idle";
}

export function statusInfo(status: unknown): StatusInfo {
  const value = asString(status);
  if (value === "success") return { label: "成功", tone: "success" };
  if (value === "already") return { label: "已签到", tone: "already" };
  if (value === "failed") return { label: "失败", tone: "failed" };
  if (value === "running") return { label: "运行中", tone: "running" };
  if (value === "queued") return { label: "排队中", tone: "queued" };
  if (value === "idle") return { label: "未开始", tone: "idle" };
  return { label: value || "—", tone: "idle" };
}

export function modeLabel(mode: unknown): string {
  return asString(mode) === "browser" ? "浏览器" : "HTTP";
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return asString(error) || "操作失败，请稍后重试。";
}

export function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max - 1) + "…" : value;
}

export function toLocalInputValue(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    "T" +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

export function isoToLocalInput(iso: unknown): string {
  const raw = asString(iso);
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return toLocalInputValue(date);
}
