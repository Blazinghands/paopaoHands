export type View = "dashboard" | "tasks" | "runs" | "form";

export interface TaskItem {
  id: string;
  name: string;
  scriptId: string;
  mode: string;
  scheduleType?: string;
  runAt?: string | null;
  cron: string;
  timezone: string;
  enabled: boolean;
  status: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastMessage: string;
  secretId: string | null;
  targetValue: string;
  targetKeyword: string;
  params: Record<string, unknown>;
  timeoutMs: number;
  retries: number;
  retryDelayMs?: number;
  notify?: string;
}

export interface RunItem {
  id: string;
  taskId: string;
  taskName: string;
  status: string;
  message: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  achievedValue: string;
  goalAchieved: boolean;
}

export interface DailyStat {
  date: string;
  total: number;
  success: number;
  failed: number;
  already: number;
}

export interface ScriptStat {
  scriptId: string;
  scriptName: string;
  total: number;
  success: number;
  failed: number;
  already: number;
  successRate: number;
  completionRate: number;
}

export interface StatsData {
  days: number;
  totalRuns: number;
  successRuns: number;
  alreadyRuns: number;
  failedRuns: number;
  completionRate: number;
  todayRuns: number;
  todaySuccess: number;
  todayAlready: number;
  byScript: ScriptStat[];
  daily: DailyStat[];
  retentionDays?: number;
  oldestRunAt?: string | null;
}

export interface ScriptParamField {
  key: string;
  label?: string;
  type?: string;
  required?: boolean;
  options?: string[];
  placeholder?: string;
}

export interface ScriptCredentialField {
  key: string;
  label?: string;
  type?: string;
  required?: boolean;
}

export interface ScriptItem {
  id: string;
  name: string;
  mode: string;
  summary?: string;
  builtin?: boolean;
  params?: ScriptParamField[];
  credentials?: ScriptCredentialField[];
}

export interface SecretItem {
  id: string;
  name: string;
  keys: string[];
  usedBy?: string[];
}

export interface CronPreviewData {
  cron: string;
  timezone: string | null;
  times: string[];
}

export interface ToolOutput {
  ok: boolean;
  summary: string;
  data?: Record<string, unknown>;
  hint?: string;
  error?: { code: string; message: string; retryable?: boolean };
}

export interface ToolCallResponse {
  data: Record<string, unknown>;
  summary: string;
  hint?: string;
}

export type TaskFilter = "all" | "enabled" | "disabled" | "failed";
export type RunFilter = "all" | "success" | "already" | "failed";

export interface RunDetail {
  loading: boolean;
  logs: string;
  error: string;
}

export interface CronPreviewState {
  state: "idle" | "loading" | "ok" | "error";
  times: string[];
  message: string;
}

export interface FormState {
  mode: "create" | "edit";
  taskId: string;
  name: string;
  script: string;
  secret: string;
  scheduleType: "cron" | "once";
  cron: string;
  runAt: string;
  timezone: string;
  params: Record<string, string>;
  targetValue: string;
  targetKeyword: string;
  timeoutSec: string;
  retries: string;
  retryDelaySec: string;
  notify: string;
  enabled: boolean;
  submitting: boolean;
  error: string;
  cronPreview: CronPreviewState;
}
