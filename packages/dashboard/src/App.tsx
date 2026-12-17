import { t } from "./i18n"
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { api, errorMessage, readToken, subscribeEvents, writeToken } from "./api"
import { getLang, subscribeLang } from "./i18n"
import { ConnectionDialog } from "./components/Dialog"
import { Sidebar } from "./components/Sidebar"
import { TableSkeleton } from "./components/States"
import type { LogSource } from "./components/LogDrawer"
import type { WizardRequest } from "./components/TaskWizard"
import { OverviewPage } from "./pages/OverviewPage"
import type { BatchFilter, BatchState, Notify, ThemePreference, View } from "./types"

const loadTasksPage = () => import("./pages/TasksPage")
const loadRunsPage = () => import("./pages/RunsPage")
const loadScriptsPage = () => import("./pages/ScriptsPage")
const loadStatsPage = () => import("./pages/StatsPage")
const loadSecretsPage = () => import("./pages/SecretsPage")
const loadSettingsPage = () => import("./pages/SettingsPage")
const loadTaskWizard = () => import("./components/TaskWizard")
const loadLogDrawer = () => import("./components/LogDrawer")

const TasksPage = lazy(() => loadTasksPage().then((module) => ({ default: module.TasksPage })))
const RunsPage = lazy(() => loadRunsPage().then((module) => ({ default: module.RunsPage })))
const ScriptsPage = lazy(() => loadScriptsPage().then((module) => ({ default: module.ScriptsPage })))
const StatsPage = lazy(() => loadStatsPage().then((module) => ({ default: module.StatsPage })))
const SecretsPage = lazy(() => loadSecretsPage().then((module) => ({ default: module.SecretsPage })))
const SettingsPage = lazy(() => loadSettingsPage().then((module) => ({ default: module.SettingsPage })))
const TaskWizard = lazy(() => loadTaskWizard().then((module) => ({ default: module.TaskWizard })))
const LogDrawer = lazy(() => loadLogDrawer().then((module) => ({ default: module.LogDrawer })))

const IDLE_PRELOADS = [
  loadTaskWizard,
  loadLogDrawer,
  loadTasksPage,
  loadRunsPage,
  loadStatsPage,
  loadScriptsPage,
  loadSecretsPage,
  loadSettingsPage
]

const THEME_KEY = "oac.theme"

function readPreference(): ThemePreference {
  try {
    const value = window.localStorage.getItem(THEME_KEY)
    if (value === "light" || value === "dark" || value === "system") return value
  } catch {
    /* 存储不可用 */
  }
  return "system"
}

function systemIsDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
  } catch {
    return false
  }
}

export function App() {
  const lang = useSyncExternalStore(subscribeLang, getLang, getLang)
  const [view, setView] = useState<View>({ name: "overview" })
  const [version, setVersion] = useState(0)
  const [logVersion, setLogVersion] = useState(0)
  const [token, setToken] = useState(readToken)
  const [preference, setPreference] = useState<ThemePreference>(readPreference)
  const [systemDark, setSystemDark] = useState(systemIsDark)
  const [connectionOpen, setConnectionOpen] = useState(false)
  const [connected, setConnected] = useState(false)
  const [live, setLive] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)
  const [wizard, setWizard] = useState<WizardRequest | null>(null)
  const [logSource, setLogSource] = useState<LogSource | null>(null)
  const [batch, setBatch] = useState<BatchState | null>(null)
  const [batchBusy, setBatchBusy] = useState(false)
  const lastLogTick = useRef(0)

  const refresh = useCallback(() => setVersion((current) => current + 1), [])
  const bumpLog = useCallback(() => setLogVersion((current) => current + 1), [])
  const notify = useCallback<Notify>((message) => setToast({ id: Date.now() + Math.random(), message }), [])

  useEffect(() => {
    let cancelled = false
    const preload = () => {
      if (cancelled) return
      for (const load of IDLE_PRELOADS) void load().catch(() => undefined)
    }
    let idleId: number | undefined
    let timer: number | undefined
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(preload, { timeout: 2500 })
    } else {
      timer = window.setTimeout(preload, 900)
    }
    return () => {
      cancelled = true
      if (idleId !== undefined) window.cancelIdleCallback(idleId)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN"
    document.title = lang === "en" ? "PaopaoHands" : "泡泡之手"
  }, [lang])

  useEffect(() => {
    const dark = preference === "dark" || (preference === "system" && systemDark)
    document.documentElement.dataset.theme = dark ? "dark" : "light"
    try {
      window.localStorage.setItem(THEME_KEY, preference)
    } catch {
      /* 存储不可用 */
    }
  }, [preference, systemDark])

  useEffect(() => {
    return subscribeEvents((kind) => {
      if (kind === "log") {
        const now = Date.now()
        if (now - lastLogTick.current < 500) return
        lastLogTick.current = now
        bumpLog()
        return
      }
      refresh()
    }, setLive)
  }, [token, refresh, bumpLog])

  useEffect(() => {
    let active = true
    const check = () => {
      api.health()
        .then(() => { if (active) setConnected(true) })
        .catch(() => { if (active) setConnected(false) })
    }
    check()
    const timer = window.setInterval(check, 30000)
    return () => { active = false; window.clearInterval(timer) }
  }, [token, version])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const saveConnection = (value: string) => {
    const trimmed = value.trim()
    writeToken(trimmed)
    setToken(trimmed)
    setConnectionOpen(false)
    notify(t("连接设置已保存"))
    refresh()
  }

  const navigate = (next: View) => {
    setView(next)
    window.scrollTo({ top: 0 })
  }

  const openLog = (source: LogSource) => setLogSource(source)

  const runBatch = async (filter: BatchFilter) => {
    setBatchBusy(true)
    try {
      const result = await api.batchRun({ filter })
      setBatch({ ids: result.queued, at: Date.now() })
      notify(t("已加入运行队列：{count} 个任务", { count: result.queued.length }))
      navigate({ name: "runs" })
      refresh()
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setBatchBusy(false)
    }
  }

  const rerunFromLog = () => {
    const runId = logSource?.runId
    if (!runId) return
    api.run(runId)
      .then((record) => api.runTask(record.taskId).then((result) => setLogSource({ runId: result.runId, title: record.taskName })))
      .catch((cause: unknown) => notify(errorMessage(cause)))
  }

  const currentView = () => {
    switch (view.name) {
      case "overview":
        return <OverviewPage version={version} navigate={navigate} notify={notify} onRefresh={refresh} onOpenWizard={setWizard} onOpenLog={openLog} onBatch={(filter) => void runBatch(filter)} batchBusy={batchBusy} />
      case "tasks":
        return <TasksPage version={version} navigate={navigate} notify={notify} onRefresh={refresh} onOpenWizard={setWizard} onOpenLog={openLog} onBatch={(filter) => void runBatch(filter)} batchBusy={batchBusy} />
      case "scripts":
        return <ScriptsPage version={version} notify={notify} onRefresh={refresh} onOpenWizard={setWizard} onOpenLog={openLog} />
      case "runs":
        return <RunsPage version={version} taskId={view.taskId} status={view.status} navigate={navigate} notify={notify} onRefresh={refresh} onOpenLog={openLog} onBatch={(filter) => void runBatch(filter)} batch={batch} batchBusy={batchBusy} />
      case "stats":
        return <StatsPage version={version} navigate={navigate} notify={notify} onRefresh={refresh} />
      case "secrets":
        return <SecretsPage version={version} navigate={navigate} notify={notify} onRefresh={refresh} />
      case "settings":
        return <SettingsPage notify={notify} preference={preference} onThemeChange={setPreference} />
    }
  }

  if (wizard) {
    return (
      <div className="studio-root">
        <Suspense fallback={<div className="studio-loading"><TableSkeleton columns={[4, 2]} rows={6} /></div>}>
          <TaskWizard
            request={wizard}
            notify={notify}
            live={live}
            onOpenLog={openLog}
            onClose={() => setWizard(null)}
            onDone={() => { setWizard(null); refresh() }}
          />
        </Suspense>
        {logSource ? (
          <Suspense fallback={null}>
            <LogDrawer source={logSource} onClose={() => setLogSource(null)} notify={notify} version={version + logVersion} live={live} onRerun={rerunFromLog} onDeleted={refresh} onRecovered={refresh} />
          </Suspense>
        ) : null}
        {toast ? (
          <div className="toast" role="status" key={toast.id}>{toast.message}</div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="app-shell">
      <Sidebar
        active={view.name}
        navigate={navigate}
        preference={preference}
        onThemeChange={setPreference}
        onOpenConnection={() => setConnectionOpen(true)}
        connected={connected}
      />
      <div className="app-main">
        <Suspense fallback={<div className="page"><TableSkeleton columns={[3, 3, 2, 2]} rows={5} /></div>}>
          <div className="page-enter" key={view.name === "runs" ? view.name + (view.taskId ?? "") + (view.status ?? "") : view.name}>{currentView()}</div>
        </Suspense>
      </div>
      {connectionOpen ? (
        <ConnectionDialog token={token} onSave={saveConnection} onClose={() => setConnectionOpen(false)} />
      ) : null}
      {logSource ? (
        <Suspense fallback={null}>
          <LogDrawer source={logSource} onClose={() => setLogSource(null)} notify={notify} version={version + logVersion} live={live} onRerun={rerunFromLog} onDeleted={refresh} onRecovered={refresh} />
        </Suspense>
      ) : null}
      {toast ? (
        <div className="toast" role="status" key={toast.id}>{toast.message}</div>
      ) : null}
    </div>
  )
}
