import { useCallback, useEffect, useRef, useState } from "react"
import { api, errorMessage, readToken, subscribeEvents, writeToken } from "./api"
import { ConnectionDialog } from "./components/Dialog"
import { LogDrawer } from "./components/LogDrawer"
import type { LogSource } from "./components/LogDrawer"
import { Sidebar } from "./components/Sidebar"
import { TaskWizard } from "./components/TaskWizard"
import type { WizardRequest } from "./components/TaskWizard"
import { OverviewPage } from "./pages/OverviewPage"
import { RunsPage } from "./pages/RunsPage"
import { ScriptsPage } from "./pages/ScriptsPage"
import { StatsPage } from "./pages/StatsPage"
import { SecretsPage } from "./pages/SecretsPage"
import { SettingsPage } from "./pages/SettingsPage"
import { TasksPage } from "./pages/TasksPage"
import type { BatchFilter, BatchState, Notify, ThemePreference, View } from "./types"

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
  const [view, setView] = useState<View>({ name: "overview" })
  const [version, setVersion] = useState(0)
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
  const notify = useCallback<Notify>((message) => setToast({ id: Date.now() + Math.random(), message }), [])

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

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
      }
      refresh()
    }, setLive)
  }, [token, refresh])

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
    notify("连接设置已保存")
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
      notify("已加入运行队列：" + result.queued.length + " 个任务")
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
        <div className="page-enter" key={view.name === "runs" ? view.name + (view.taskId ?? "") + (view.status ?? "") : view.name}>{currentView()}</div>
      </div>
      {connectionOpen ? (
        <ConnectionDialog token={token} onSave={saveConnection} onClose={() => setConnectionOpen(false)} />
      ) : null}
      {wizard ? (
        <TaskWizard
          request={wizard}
          notify={notify}
          live={live}
          onOpenLog={openLog}
          onClose={() => setWizard(null)}
          onDone={() => { setWizard(null); refresh() }}
        />
      ) : null}
      <LogDrawer source={logSource} onClose={() => setLogSource(null)} notify={notify} version={version} live={live} onRerun={rerunFromLog} />
      {toast ? (
        <div className="toast" role="status" key={toast.id}>{toast.message}</div>
      ) : null}
    </div>
  )
}
