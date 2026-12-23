import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent, WheelEvent as ReactWheelEvent, ClipboardEvent as ReactClipboardEvent } from "react"
import { api, errorMessage, subscribeLoginFrames } from "../api"
import { Modal } from "./Dialog"
import { SecretForm } from "./SecretForm"
import { CheckIcon, ChevronLeftIcon, ExternalIcon, KeyIcon, RefreshIcon, SpinnerIcon } from "../icons"
import type { LoginCaptureResult, LoginFrame, LoginSessionInfo, LoginStreamFrame, Notify, Task } from "../types"
import { credentialExpiryInfo, formatTime, taskSiteUrl } from "../utils"

type Phase = "consent" | "auto" | "manual" | "done"

interface LoginScreenMeta {
  width: number
  height: number
  url: string
  title: string
}

type ClickMarkerStatus = "sending" | "executed" | "rendered" | "failed"

interface ClickMarker {
  id: number
  seq: number
  left: number
  top: number
  status: ClickMarkerStatus
  startFrameSeq: number
  createdAt: number
}

type DragPhase = "idle" | "dragging" | "sending" | "executed" | "rendered" | "failed"

interface DragStatus {
  phase: DragPhase
  startFrameSeq: number
}

interface DragGuide {
  startLeft: number
  startTop: number
  left: number
  top: number
}

interface DragSession {
  startX: number
  startY: number
  lastX: number
  lastY: number
  moved: boolean
  markerId: number
  startLeft: number
  startTop: number
  ended: boolean
  aborted: boolean
  finalPoint: { x: number; y: number } | null
  pendingPoint: { x: number; y: number } | null
  wake: (() => void) | null
}

const STREAM_QUALITY_DEFAULT = 40
const STREAM_QUALITY_MIN = 28
const STREAM_QUALITY_MAX = 40
const CLICK_DRAG_THRESHOLD = 16
const LOGIN_ACTION_TIMEOUT_MS = 15_000

function withActionTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(t("操作超时，请检查连接后重试"))), timeoutMs)
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value) },
      (cause) => { window.clearTimeout(timer); reject(cause) }
    )
  })
}

// 延迟关闭登录会话：React 严格模式会立刻重挂载，立即关闭会把刚创建的会话误关掉。
const pendingSessionCloses = new Map<string, number>()

export function LoginRecoveryActions({
  taskId,
  taskName,
  targetUrl,
  notify,
  onRecovered,
  onRerun,
  small = false,
  variant = "recover",
  triggerClassName
}: {
  taskId: string
  taskName?: string
  targetUrl?: string | null
  notify: Notify
  onRecovered?: () => void
  onRerun?: () => void
  small?: boolean
  variant?: "recover" | "extend"
  triggerClassName?: string
}) {
  const extend = variant === "extend"
  const [open, setOpen] = useState(false)
  const openRef = useRef(false)
  const [phase, setPhase] = useState<Phase>("consent")
  const [task, setTask] = useState<Task | null>(null)
  const [credentialKeys, setCredentialKeys] = useState<string[]>(["COOKIE", "USERNAME", "PASSWORD"])
  const [session, setSession] = useState<LoginSessionInfo | null>(null)
  const [captureResult, setCaptureResult] = useState<LoginCaptureResult | null>(null)
  const [loadingTask, setLoadingTask] = useState(false)
  const [busy, setBusy] = useState<"" | "start" | "manual" | "bind">("")
  const [error, setError] = useState("")

  const resolvedTargetUrl = targetUrl || taskSiteUrl(task) || ""
  const linkUrl = session?.targetUrl || resolvedTargetUrl

  useEffect(() => {
    if (!open) return
    let active = true
    setLoadingTask(true)
    setError("")
    Promise.all([
      api.task(taskId),
      api.listScripts().catch(() => [])
    ])
      .then(([loadedTask, scripts]) => {
        if (!active) return
        setTask(loadedTask)
        const descriptor = scripts.find((script) => script.id === loadedTask.scriptId)
        const keys = (descriptor?.credentials ?? []).map((field) => field.key.trim()).filter(Boolean)
        setCredentialKeys(keys.length > 0 ? keys : ["COOKIE", "USERNAME", "PASSWORD"])
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoadingTask(false) })
    return () => { active = false }
  }, [open, taskId])

  const openNow = () => {
    openRef.current = true
    setPhase("consent")
    setTask(null)
    setSession(null)
    setCaptureResult(null)
    setError("")
    setBusy("")
    setOpen(true)
  }

  const close = () => {
    openRef.current = false
    setOpen(false)
    setPhase("consent")
    setSession(null)
    setCaptureResult(null)
    setError("")
    setBusy("")
  }

  const agreeAuto = async () => {
    if (busy) return
    setBusy("start")
    setError("")
    try {
      const created = await api.startLoginSession(taskId, resolvedTargetUrl || undefined)
      if (!openRef.current) {
        void api.closeLoginSession(created.id)
        return
      }
      setSession(created)
      setPhase("auto")
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy("")
    }
  }

  const chooseManual = async () => {
    if (busy) return
    if (task) {
      setPhase("manual")
      setError("")
      return
    }
    setBusy("manual")
    setError("")
    try {
      const loaded = await api.task(taskId)
      setTask(loaded)
      setPhase("manual")
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy("")
    }
  }

  const finishManual = async (saved?: { id: string }) => {
    if (!task || !saved) {
      close()
      return
    }
    setBusy("bind")
    setError("")
    try {
      if (task.secretId !== saved.id) {
        await api.updateTask(task.id, { secretId: saved.id })
      }
      notify(extend ? t("登录信息已更新") : t("登录信息已更新，可以重新运行任务了"))
      onRecovered?.()
      close()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy("")
    }
  }

  const handleCaptured = (result: LoginCaptureResult) => {
    setCaptureResult(result)
    setPhase("done")
    notify(extend ? t("登录凭证已更新，有效期已刷新") : t("已自动获取并保存登录凭证"))
    onRecovered?.()
  }

  const sizeClass = small ? " btn-sm" : ""
  const captureExpiry = credentialExpiryInfo(captureResult?.expiresAt)

  return (
    <>
      <span className="login-recovery-actions" onClick={(event) => event.stopPropagation()}>
        {!extend && resolvedTargetUrl ? (
          <a
            className={"btn" + sizeClass + " btn-secondary login-site-link"}
            href={resolvedTargetUrl}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalIcon />{t("前往目标网站")}
          </a>
        ) : null}
        {extend ? (
          <button className={triggerClassName ?? "btn" + sizeClass + " btn-secondary"} type="button" onClick={openNow}>
            <RefreshIcon />{t("手动延长登录")}
          </button>
        ) : (
          <button className={"btn" + sizeClass + " btn-primary"} type="button" onClick={openNow}>
            <KeyIcon />{t("修复登录信息")}
          </button>
        )}
      </span>

      {open ? (
        <span className="login-recovery-modal" onClick={(event) => event.stopPropagation()}>
        <Modal
          title={extend ? t("手动延长登录") : t("修复登录信息")}
          onClose={close}
          wide
          className={"dialog--login" + (phase === "auto" ? " dialog--login-auto" : "")}
        >
          {phase === "consent" ? (
            <div className="login-recovery">
              <p className="login-recovery-lead">
                {extend
                  ? t("在内置浏览器里打开目标网站登录页，完成登录后会重新读取并保存这个登录信息的账号密码和 Cookie，并更新凭证过期时间。")
                  : t("本次运行失败，可能是登录信息过期或缺失。可以先打开目标网站确认，再选择让泡泡之手自动获取新的登录凭证，或自己手动填写。")}
              </p>

              <div className="login-target-card">
                <span className="login-target-label">{t("目标网站")}</span>
                {resolvedTargetUrl ? (
                  <a className="login-target-url" href={resolvedTargetUrl} target="_blank" rel="noreferrer">
                    {resolvedTargetUrl}<ExternalIcon />
                  </a>
                ) : (
                  <span className="cell-muted">{t("任务参数里没有记录网站地址；仍然可以尝试自动打开，或直接手动填写。")}</span>
                )}
              </div>

              {error ? <p className="form-error" role="alert">{error}</p> : null}

              <section className="login-consent">
                <h3 className="section-title">{t("是否允许泡泡之手自动获取账号密码和 Cookie？")}</h3>
                <p className="section-note">
                  {extend
                    ? t("同意后，泡泡之手会在服务器里的浏览器打开目标网站登录页，并把页面画面显示在这里。你完成登录（输入账号密码或扫码）后，系统会自动读取账号、密码和 Cookie，加密保存到这个登录信息。账号密码和 Cookie 只保存在你自己的服务器里。")
                    : t("同意后，泡泡之手会在服务器里的浏览器打开目标网站登录页，并把页面画面显示在这里。你完成登录（输入账号密码或扫码）后，系统会自动读取账号、密码和 Cookie，加密保存到该任务的登录信息。账号密码和 Cookie 只保存在你自己的服务器里。")}
                </p>
                <ul className="login-consent-list">
                  <li>{t("同意自动获取：在面板里完成登录，点一下按钮就自动读取并保存凭证。")}</li>
                  <li>{t("不同意：关闭自动获取，改由你自己手动填写 Cookie、账号密码等登录信息。")}</li>
                </ul>
              </section>

              <div className="dialog-actions login-consent-actions">
                <button className="btn btn-secondary" type="button" disabled={Boolean(busy) || loadingTask} onClick={() => void chooseManual()}>
                  {busy === "manual" ? <><SpinnerIcon />{t("正在准备…")}</> : t("不同意，手动填写")}
                </button>
                <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={() => void agreeAuto()}>
                  {busy === "start" ? <><SpinnerIcon />{t("正在打开登录页…")}</> : t("同意，自动获取")}
                </button>
              </div>
            </div>
          ) : null}

          {phase === "manual" ? (
            <div className="login-recovery">
              <p className="login-recovery-lead">
                {extend
                  ? t("已关闭自动获取。请在下面手动更新这个登录信息（例如 Cookie、账号密码），保存后会同步到关联任务。")
                  : t("已关闭自动获取。请在下面手动填写这个任务的登录信息（例如 Cookie、账号密码），保存后会关联到这个任务。")}
              </p>
              {error ? <p className="form-error" role="alert">{error}</p> : null}
              {task ? (
                <SecretForm
                  id={task.secretId ?? undefined}
                  tasks={[task]}
                  notify={notify}
                  initialName={task.secretId ? undefined : t("{name} · 登录信息", { name: taskName || task.name })}
                  initialKeys={task.secretId ? undefined : credentialKeys}
                  onDone={(saved) => { void finishManual(saved) }}
                  onCancel={close}
                />
              ) : (
                <p className="field-help">{t("正在读取任务信息…")}</p>
              )}
            </div>
          ) : null}

          {phase === "auto" && session ? (
            <RemoteLogin
              session={session}
              siteUrl={session.targetUrl}
              notify={notify}
              onCaptured={handleCaptured}
            />
          ) : null}

          {phase === "done" && captureResult ? (
            <div className="login-recovery login-done">
              <div className="login-done-hero">
                <span className="login-done-icon" aria-hidden="true"><CheckIcon /></span>
                <div>
                  <h3>{t("已自动获取并保存登录凭证")}</h3>
                  <p>{extend ? t("新的登录凭证已经加密保存，有效期已刷新，之后运行任务会直接使用。") : t("新的登录信息已经加密保存到这个任务，下次自动运行会直接使用。")}</p>
                </div>
              </div>
              <dl className="result-facts">
                <div className="result-fact">
                  <dt>{t("已更新字段")}</dt>
                  <dd>{captureResult.updatedKeys.length > 0 ? captureResult.updatedKeys.join("、") : "—"}</dd>
                </div>
                <div className="result-fact">
                  <dt>{t("凭证过期时间")}</dt>
                  <dd>
                    {captureExpiry.state === "unknown"
                      ? t("未识别到过期时间")
                      : captureExpiry.state === "expired"
                        ? t("{time}（已过期）", { time: captureExpiry.expiresAtText })
                        : t("{time}（还有 {days} 天）", { time: captureExpiry.expiresAtText, days: captureExpiry.daysLeft ?? 0 })}
                  </dd>
                </div>
                <div className="result-fact">
                  <dt>{t("预计下次手动登录")}</dt>
                  <dd>
                    {captureExpiry.state === "unknown"
                      ? t("无法预估")
                      : captureExpiry.state === "expired"
                        ? t("现在就需要重新登录")
                        : t("{time} 前后", { time: formatTime(captureExpiry.nextLoginAt?.toISOString()) })}
                  </dd>
                </div>
              </dl>
              <div className="dialog-actions">
                <button className="btn btn-secondary" type="button" onClick={close}>{t("关闭")}</button>
                {onRerun ? (
                  <button className="btn btn-primary" type="button" onClick={() => { close(); onRerun() }}>
                    <RefreshIcon />{t("立即重跑任务")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </Modal>
        </span>
      ) : null}
    </>
  )
}

function RemoteLogin({
  session,
  siteUrl,
  notify: _notify,
  onCaptured
}: {
  session: LoginSessionInfo
  siteUrl: string
  notify: Notify
  onCaptured: (result: LoginCaptureResult) => void
}) {
  const [screen, setScreen] = useState<LoginScreenMeta | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<"" | "capture" | "nav">("")
  const [textInput, setTextInput] = useState("")
  const [viewerReady, setViewerReady] = useState(false)
  const [clickMarkers, setClickMarkers] = useState<ClickMarker[]>([])
  const [dragGuide, setDragGuide] = useState<DragGuide | null>(null)
  const [dragStatus, setDragStatus] = useState<DragStatus>({ phase: "idle", startFrameSeq: 0 })
  const [pendingActions, setPendingActions] = useState(0)
  const markerIdRef = useRef(0)
  const clickOrderRef = useRef({ seq: 0, at: 0 })
  const frameSeqRef = useRef(0)
  const viewerRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<DragSession | null>(null)
  const dragLoopRef = useRef<DragSession | null>(null)
  const actionQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingTextRef = useRef("")
  const textTimerRef = useRef<number | undefined>(undefined)
  const streamFrameSeenRef = useRef(false)
  const wheelPendingRef = useRef<{ x: number; y: number; deltaY: number } | null>(null)
  const wheelTimerRef = useRef<number | undefined>(undefined)
  const qualityRef = useRef(STREAM_QUALITY_DEFAULT)
  const offsetRef = useRef<number | null>(null)
  const latencyEmaRef = useRef(0)
  const lastQualityAtRef = useRef(0)
  const goodStreakRef = useRef(0)

  useEffect(() => {
    let active = true
    let decoding = false
    let pending: LoginStreamFrame | null = null
    streamFrameSeenRef.current = false
    frameSeqRef.current = 0
    clickOrderRef.current = { seq: 0, at: 0 }
    setClickMarkers([])
    setDragGuide(null)
    setDragStatus({ phase: "idle", startFrameSeq: 0 })
    qualityRef.current = STREAM_QUALITY_DEFAULT
    offsetRef.current = null
    latencyEmaRef.current = 0
    lastQualityAtRef.current = 0
    goodStreakRef.current = 0

    const updateScreen = (next: LoginScreenMeta) => {
      setScreen((prev) => (
        prev && prev.width === next.width && prev.height === next.height && prev.url === next.url && prev.title === next.title
          ? prev
          : { width: next.width, height: next.height, url: next.url, title: next.title }
      ))
    }

    const drawBitmap = async (next: LoginStreamFrame): Promise<boolean> => {
      const bytes = next.jpeg
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "image/jpeg" })
      const bitmap = await createImageBitmap(blob)
      try {
        const canvas = screenRef.current
        if (!canvas || !active) return false
        if (canvas.width !== next.width || canvas.height !== next.height) {
          canvas.width = next.width
          canvas.height = next.height
        }
        const ctx = canvas.getContext("2d")
        if (!ctx) return false
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        return true
      } finally {
        bitmap.close()
      }
    }

    // 用帧的发送时间估算真实排队延迟，网络拥塞时自动降低画质
    const reportLatency = (next: LoginStreamFrame) => {
      const now = Date.now()
      const sample = now - next.sentAt
      if (offsetRef.current === null || sample < offsetRef.current) offsetRef.current = sample
      const latency = Math.max(0, sample - offsetRef.current)
      latencyEmaRef.current = latencyEmaRef.current === 0 ? latency : latencyEmaRef.current * 0.8 + latency * 0.2
      if (now - lastQualityAtRef.current < 2000) return
      const current = qualityRef.current
      let target = current
      if (latencyEmaRef.current > 200 && current > STREAM_QUALITY_MIN) {
        target = Math.max(STREAM_QUALITY_MIN, current - 8)
        goodStreakRef.current = 0
      } else if (latencyEmaRef.current < 70 && current < STREAM_QUALITY_MAX) {
        goodStreakRef.current += 1
        // 连续几个窗口都顺畅才缓慢恢复画质，避免频繁重启画面流
        if (goodStreakRef.current >= 4) {
          target = Math.min(STREAM_QUALITY_MAX, current + 4)
          goodStreakRef.current = 0
        }
      } else {
        goodStreakRef.current = 0
      }
      if (target === current) return
      qualityRef.current = target
      lastQualityAtRef.current = now
      void api.setLoginStreamQuality(session.id, target).catch(() => undefined)
    }

    // 新画面到达后，把已发送的点击标记从“已执行”推进到“已生效”。
    const markFramePainted = () => {
      const seq = ++frameSeqRef.current
      setClickMarkers((current) => {
        let changed = false
        const next = current.map((marker) => {
          if (marker.status === "executed" && marker.startFrameSeq < seq) {
            changed = true
            return { ...marker, status: "rendered" as const }
          }
          return marker
        })
        return changed ? next : current
      })
      setDragStatus((current) => (
        current.phase === "executed" && current.startFrameSeq < seq
          ? { ...current, phase: "rendered" }
          : current
      ))
    }

    // 逐帧顺序解码，解码来不及时只保留最新一帧，避免旧帧堆积造成延迟
    const pump = async () => {
      if (decoding) return
      decoding = true
      try {
        while (active && pending) {
          const next = pending
          pending = null
          let drawn = false
          try {
            drawn = await drawBitmap(next)
          } catch {
            drawn = false
          }
          if (!active) return
          if (!drawn) continue
          updateScreen(next)
          markFramePainted()
          setError("")
          reportLatency(next)
        }
      } finally {
        decoding = false
        if (active && pending) void pump()
      }
    }

    const applyFallbackFrame = (next: LoginFrame) => {
      const loader = new Image()
      loader.decoding = "async"
      loader.onload = () => {
        if (!active) return
        const canvas = screenRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        if (canvas.width !== next.width || canvas.height !== next.height) {
          canvas.width = next.width
          canvas.height = next.height
        }
        ctx.drawImage(loader, 0, 0, canvas.width, canvas.height)
        updateScreen({ width: next.width, height: next.height, url: next.url, title: next.title })
        markFramePainted()
        setError("")
      }
      loader.src = next.image
    }

    const unsubscribe = subscribeLoginFrames(session.id, {
      onFrame: (next) => {
        streamFrameSeenRef.current = true
        qualityRef.current = next.quality
        pending = next
        void pump()
      },
      onError: (message) => setError(message)
    })
    // 画面流迟迟没有画面时退化为轮询，流恢复后自动停止
    const startedAt = Date.now()
    const fallback = window.setInterval(() => {
      if (streamFrameSeenRef.current || Date.now() - startedAt < 1200) return
      void api.loginFrame(session.id).then((next) => {
        if (active && !streamFrameSeenRef.current) applyFallbackFrame(next)
      }).catch(() => undefined)
    }, 1000)
    return () => {
      active = false
      pending = null
      unsubscribe()
      window.clearInterval(fallback)
    }
  }, [session.id])

  useEffect(() => {
    const pending = pendingSessionCloses.get(session.id)
    if (pending !== undefined) {
      window.clearTimeout(pending)
      pendingSessionCloses.delete(session.id)
    }
    return () => {
      if (textTimerRef.current !== undefined) window.clearTimeout(textTimerRef.current)
      if (wheelTimerRef.current !== undefined) window.clearTimeout(wheelTimerRef.current)
      for (const drag of [dragRef.current, dragLoopRef.current]) {
        if (!drag) continue
        drag.aborted = true
        drag.ended = true
        drag.pendingPoint = null
        drag.finalPoint = null
        drag.wake?.()
      }
      dragRef.current = null
      const timer = window.setTimeout(() => {
        pendingSessionCloses.delete(session.id)
        void api.closeLoginSession(session.id)
      }, 700)
      pendingSessionCloses.set(session.id, timer)
    }
  }, [session.id])

  useEffect(() => {
    if (dragStatus.phase !== "rendered" && dragStatus.phase !== "failed") return
    const timer = window.setTimeout(() => setDragStatus({ phase: "idle", startFrameSeq: 0 }), 2600)
    return () => window.clearTimeout(timer)
  }, [dragStatus.phase])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now()
      setClickMarkers((current) => {
        const next = current.filter((marker) => (
          now - marker.createdAt < (marker.status === "sending" ? LOGIN_ACTION_TIMEOUT_MS + 1000 : 2600)
        ))
        return next.length === current.length ? current : next
      })
    }, 500)
    return () => window.clearInterval(timer)
  }, [])

  const runAction = (action: Record<string, unknown>, markerId?: number) => {
    setPendingActions((count) => count + 1)
    actionQueueRef.current = actionQueueRef.current.then(async () => {
      try {
        await withActionTimeout(api.loginAction(session.id, action), LOGIN_ACTION_TIMEOUT_MS)
        if (markerId !== undefined) {
          setClickMarkers((current) => current.map((marker) => {
            if (marker.id !== markerId || marker.status === "failed") return marker
            const status: ClickMarkerStatus = frameSeqRef.current > marker.startFrameSeq ? "rendered" : "executed"
            return marker.status === status ? marker : { ...marker, status }
          }))
        }
      } catch (cause) {
        setError(errorMessage(cause))
        if (markerId !== undefined) {
          setClickMarkers((current) => current.map((marker) => (
            marker.id === markerId ? { ...marker, status: "failed" as const } : marker
          )))
        }
      } finally {
        setPendingActions((count) => Math.max(0, count - 1))
      }
    })
  }

  const flushText = () => {
    if (textTimerRef.current !== undefined) {
      window.clearTimeout(textTimerRef.current)
      textTimerRef.current = undefined
    }
    const text = pendingTextRef.current
    pendingTextRef.current = ""
    if (text) runAction({ type: "type", text })
  }

  const queueText = (text: string) => {
    pendingTextRef.current += text
    if (textTimerRef.current === undefined) {
      textTimerRef.current = window.setTimeout(flushText, 80)
    }
  }

  const enqueueKey = (key: string) => {
    flushText()
    runAction({ type: "key", key })
  }

  const pointFromEvent = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const screen = screenRef.current
    if (!screen) return null
    const rect = screen.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const width = screen?.width ?? 960
    const height = screen?.height ?? 600
    return {
      x: Math.round(Math.max(0, Math.min(width, ((clientX - rect.left) / rect.width) * width))),
      y: Math.round(Math.max(0, Math.min(height, ((clientY - rect.top) / rect.height) * height)))
    }
  }

  const removeClickMarker = (id: number) => {
    setClickMarkers((current) => {
      const next = current.filter((marker) => marker.id !== id)
      return next.length === current.length ? current : next
    })
  }

  const viewerPointFromEvent = (clientX: number, clientY: number): { left: number; top: number } | null => {
    const viewer = viewerRef.current
    if (!viewer) return null
    const rect = viewer.getBoundingClientRect()
    return { left: clientX - rect.left, top: clientY - rect.top }
  }

  const startDragLoop = (drag: DragSession) => {
    dragLoopRef.current = drag
    const previous = actionQueueRef.current
    // 整个拖动过程占用同一个队列：按住、合并移动、松开严格有序，且移动不会在队列里堆积。
    actionQueueRef.current = (async () => {
      await previous
      try {
        await withActionTimeout(api.loginAction(session.id, { type: "dragStart", x: drag.startX, y: drag.startY }), LOGIN_ACTION_TIMEOUT_MS)
        while (!drag.aborted) {
          const next = drag.pendingPoint
          if (next && !drag.ended) {
            drag.pendingPoint = null
            await withActionTimeout(api.loginAction(session.id, { type: "dragMove", x: next.x, y: next.y }), LOGIN_ACTION_TIMEOUT_MS)
            continue
          }
          if (drag.ended) break
          drag.pendingPoint = null
          await new Promise<void>((resolve) => { drag.wake = resolve })
          drag.wake = null
        }
        if (drag.aborted || !drag.ended) return
        const finalPoint = drag.finalPoint ?? { x: drag.lastX, y: drag.lastY }
        const endFrameSeq = frameSeqRef.current
        setDragStatus({ phase: "sending", startFrameSeq: endFrameSeq })
        await withActionTimeout(api.loginAction(session.id, { type: "dragEnd", x: finalPoint.x, y: finalPoint.y }), LOGIN_ACTION_TIMEOUT_MS)
        if (drag.aborted) return
        setDragStatus({ phase: frameSeqRef.current > endFrameSeq ? "rendered" : "executed", startFrameSeq: endFrameSeq })
      } catch (cause) {
        if (!drag.aborted) {
          setError(errorMessage(cause))
          setDragStatus({ phase: "failed", startFrameSeq: frameSeqRef.current })
        }
      } finally {
        if (dragLoopRef.current === drag) dragLoopRef.current = null
      }
    })()
  }

  const finishDragSession = (drag: DragSession, point: { x: number; y: number }) => {
    drag.ended = true
    drag.finalPoint = point
    drag.lastX = point.x
    drag.lastY = point.y
    drag.pendingPoint = null
    drag.wake?.()
    setDragGuide(null)
    setDragStatus({ phase: "sending", startFrameSeq: frameSeqRef.current })
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event.clientX, event.clientY)
    if (!point) return
    flushWheel()
    viewerRef.current?.focus()
    setDragStatus({ phase: "idle", startFrameSeq: 0 })
    setDragGuide(null)
    const local = viewerPointFromEvent(event.clientX, event.clientY)
    let markerId = 0
    if (local) {
      const now = Date.now()
      const seq = now - clickOrderRef.current.at > 2500 ? 1 : clickOrderRef.current.seq + 1
      clickOrderRef.current = { seq, at: now }
      markerId = ++markerIdRef.current
      const marker: ClickMarker = {
        id: markerId,
        seq,
        left: local.left,
        top: local.top,
        status: "sending",
        startFrameSeq: frameSeqRef.current,
        createdAt: now
      }
      setClickMarkers((current) => [...current.slice(-4), marker])
    }
    dragRef.current = {
      startX: point.x,
      startY: point.y,
      lastX: point.x,
      lastY: point.y,
      moved: false,
      markerId,
      startLeft: local?.left ?? 0,
      startTop: local?.top ?? 0,
      ended: false,
      aborted: false,
      finalPoint: null,
      pendingPoint: null,
      wake: null
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* 部分环境不支持 pointer capture，不影响点击 */
    }
    event.preventDefault()
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const point = pointFromEvent(event.clientX, event.clientY)
    if (!point) return
    drag.lastX = point.x
    drag.lastY = point.y
    const local = viewerPointFromEvent(event.clientX, event.clientY)
    if (!drag.moved && Math.hypot(point.x - drag.startX, point.y - drag.startY) > CLICK_DRAG_THRESHOLD) {
      drag.moved = true
      if (drag.markerId > 0) removeClickMarker(drag.markerId)
      if (local) setDragGuide({ startLeft: drag.startLeft, startTop: drag.startTop, left: local.left, top: local.top })
      setDragStatus({ phase: "dragging", startFrameSeq: 0 })
      startDragLoop(drag)
    }
    if (!drag.moved) return
    if (local) setDragGuide({ startLeft: drag.startLeft, startTop: drag.startTop, left: local.left, top: local.top })
    drag.pendingPoint = point
    drag.wake?.()
  }

  const onPointerCancel = () => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    if (!drag.moved) {
      if (drag.markerId > 0) removeClickMarker(drag.markerId)
      return
    }
    finishDragSession(drag, { x: drag.lastX, y: drag.lastY })
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    const point = pointFromEvent(event.clientX, event.clientY) ?? { x: drag.lastX, y: drag.lastY }
    flushText()
    if (drag.moved) {
      finishDragSession(drag, point)
    } else {
      runAction({ type: "click", x: point.x, y: point.y }, drag.markerId || undefined)
    }
  }

  const flushWheel = () => {
    if (wheelTimerRef.current !== undefined) {
      window.clearTimeout(wheelTimerRef.current)
      wheelTimerRef.current = undefined
    }
    const pending = wheelPendingRef.current
    wheelPendingRef.current = null
    if (!pending) return
    runAction({ type: "wheel", x: pending.x, y: pending.y, deltaY: Math.round(pending.deltaY) })
  }

  const onWheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event.clientX, event.clientY)
    if (!point) return
    const pending = wheelPendingRef.current
    if (pending) {
      pending.x = point.x
      pending.y = point.y
      pending.deltaY = Math.max(-2000, Math.min(2000, pending.deltaY + event.deltaY))
    } else {
      wheelPendingRef.current = { x: point.x, y: point.y, deltaY: Math.max(-2000, Math.min(2000, event.deltaY)) }
    }
    if (wheelTimerRef.current === undefined) {
      wheelTimerRef.current = window.setTimeout(flushWheel, 50)
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key.length === 1) {
      event.preventDefault()
      queueText(event.key)
      return
    }
    const keys: Record<string, string> = {
      Enter: "Enter",
      Tab: "Tab",
      Backspace: "Backspace",
      Delete: "Delete",
      ArrowUp: "ArrowUp",
      ArrowDown: "ArrowDown",
      ArrowLeft: "ArrowLeft",
      ArrowRight: "ArrowRight",
      Home: "Home",
      End: "End",
      Escape: "Escape",
      PageUp: "PageUp",
      PageDown: "PageDown"
    }
    const mapped = keys[event.key]
    if (mapped) {
      event.preventDefault()
      enqueueKey(mapped)
    }
  }

  const onPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const text = event.clipboardData.getData("text")
    if (!text) return
    event.preventDefault()
    flushText()
    runAction({ type: "type", text })
  }

  const sendTextInput = () => {
    const text = textInput
    if (!text) return
    setTextInput("")
    flushText()
    runAction({ type: "type", text })
    viewerRef.current?.focus()
  }

  const nav = async (type: "back" | "reload") => {
    flushText()
    setBusy("nav")
    try {
      await actionQueueRef.current
      await api.loginAction(session.id, { type })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy("")
    }
  }

  const saveCaptured = async () => {
    if (busy === "capture") return
    flushText()
    setBusy("capture")
    setError("")
    try {
      await actionQueueRef.current
      const result = await api.captureLogin(session.id)
      onCaptured(result)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy("")
    }
  }

  const currentUrl = screen?.url || session.url || siteUrl
  const title = screen?.title || session.title || t("登录页面")
  const inputDisabled = busy === "capture"
  const latestMarker = clickMarkers.length > 0 ? clickMarkers[clickMarkers.length - 1] : null
  let actionStatus = ""
  let actionStatusTone: ClickMarkerStatus | "busy" = "busy"
  if (dragStatus.phase === "dragging") {
    actionStatusTone = "sending"
    actionStatus = t("正在拖动，松开后提交")
  } else if (dragStatus.phase === "sending") {
    actionStatusTone = "sending"
    actionStatus = t("拖动已提交，等待响应")
  } else if (dragStatus.phase === "executed") {
    actionStatusTone = "executed"
    actionStatus = t("拖动已执行，等待画面刷新")
  } else if (dragStatus.phase === "rendered") {
    actionStatusTone = "rendered"
    actionStatus = t("拖动已生效，画面已更新")
  } else if (dragStatus.phase === "failed") {
    actionStatusTone = "failed"
    actionStatus = t("拖动发送失败")
  } else if (pendingActions > 0 && (!latestMarker || latestMarker.status === "rendered" || latestMarker.status === "failed")) {
    actionStatus = t("正在同步操作…")
  } else if (latestMarker) {
    actionStatusTone = latestMarker.status
    if (latestMarker.status === "sending") actionStatus = t("点击 #{seq} 已记录，等待响应", { seq: latestMarker.seq })
    else if (latestMarker.status === "executed") actionStatus = t("点击 #{seq} 已执行，等待画面刷新", { seq: latestMarker.seq })
    else if (latestMarker.status === "rendered") actionStatus = t("点击 #{seq} 已生效，画面已更新", { seq: latestMarker.seq })
    else actionStatus = t("点击 #{seq} 发送失败", { seq: latestMarker.seq })
  }
  const dragGeometry = dragGuide ? (() => {
    const dx = dragGuide.left - dragGuide.startLeft
    const dy = dragGuide.top - dragGuide.startTop
    return {
      left: dragGuide.startLeft,
      top: dragGuide.startTop,
      length: Math.hypot(dx, dy),
      angle: Math.atan2(dy, dx),
      dotLeft: dragGuide.left,
      dotTop: dragGuide.top
    }
  })() : null

  return (
    <div className="remote-login">
      <div className="remote-login-bar">
        <div className="remote-login-page">
          <strong className="remote-login-title" title={title}>{title || t("登录页面")}</strong>
          <span className="remote-login-url" title={currentUrl}>{currentUrl}</span>
        </div>
        <div className="remote-login-tools">
          <button className="btn btn-sm btn-secondary" type="button" disabled={busy === "nav"} onClick={() => void nav("back")} title={t("后退")}>
            <ChevronLeftIcon />{t("后退")}
          </button>
          <button className="btn btn-sm btn-secondary" type="button" disabled={busy === "nav"} onClick={() => void nav("reload")} title={t("刷新页面")}>
            <RefreshIcon />{t("刷新")}
          </button>
        </div>
      </div>

      <p className="remote-login-guide">
        {t("先点击画面里的输入框，再直接用键盘输入英文、数字和密码；扫码登录直接用手机扫描画面里的二维码；粘贴或输入中文可用下方输入框。登录成功后点最下面的「读取并保存登录凭证」。")}
      </p>
      <p className="remote-login-captcha-tip">
        {t("遇到图形或文字点选验证：按提示依次点击图中的图形或文字，点击位置会显示序号和状态；等「确定」按钮变亮后再点确定，点错后会自动换一题。滑块验证可直接按住拖动，画面会显示跟手轨迹，松开后自动提交。")}
      </p>

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <div
        className="remote-login-viewer"
        ref={viewerRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onFocus={() => setViewerReady(true)}
        onBlur={() => setViewerReady(false)}
        aria-label={t("目标网站登录画面")}
      >
        <canvas
          ref={screenRef}
          className="remote-login-screen"
          aria-label={t("目标网站登录画面")}
          width={screen?.width ?? 960}
          height={screen?.height ?? 600}
          style={screen ? undefined : { display: "none" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onWheel={onWheel}
        />
        {clickMarkers.map((marker) => (
          <span
            key={marker.id}
            className={`remote-login-click-marker remote-login-click-marker-${marker.status}`}
            style={{ left: marker.left, top: marker.top }}
            aria-hidden="true"
          >
            <span className="remote-login-click-marker-ring" />
            <span className="remote-login-click-marker-badge">
              {marker.status === "rendered" ? "✓" : marker.status === "failed" ? "!" : marker.seq}
            </span>
          </span>
        ))}
        {dragGeometry ? (
          <>
            <span
              className="remote-login-drag-line"
              style={{
                left: dragGeometry.left,
                top: dragGeometry.top,
                width: dragGeometry.length,
                transform: `rotate(${dragGeometry.angle}rad)`
              }}
              aria-hidden="true"
            />
            <span
              className="remote-login-drag-dot"
              style={{ left: dragGeometry.dotLeft, top: dragGeometry.dotTop }}
              aria-hidden="true"
            />
          </>
        ) : null}
        {actionStatus && screen ? (
          <span className={`remote-login-pending remote-login-pending--${actionStatusTone}`} role="status">{actionStatus}</span>
        ) : null}
        {!screen ? (
          <div className="remote-login-loading">
            <SpinnerIcon />
            <span>{t("正在打开目标网站登录页…")}</span>
          </div>
        ) : null}
        {!viewerReady && screen ? (
          <span className="remote-login-focus-hint">{t("点一下画面即可用键盘输入")}</span>
        ) : null}
      </div>

      <div className="remote-login-type-row">
        <input
          className="input"
          value={textInput}
          disabled={inputDisabled}
          placeholder={t("粘贴或输入中文、手机号、长文本，再点「发送到页面」")}
          aria-label={t("输入要发送到登录页面的文字")}
          onChange={(event) => setTextInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              sendTextInput()
            }
          }}
        />
        <button className="btn btn-secondary" type="button" disabled={!textInput || inputDisabled} onClick={sendTextInput}>
          {t("发送到页面")}
        </button>
      </div>

      <div className="remote-login-actions">
        <span className="remote-login-tip">
          {t("登录后请确认画面已经进入登录后的页面，再点右侧按钮。")}
        </span>
        <button className="btn btn-primary" type="button" disabled={busy === "capture" || !screen} onClick={() => void saveCaptured()}>
          {busy === "capture" ? <><SpinnerIcon />{t("正在读取并保存…")}</> : <><KeyIcon />{t("我已完成登录，读取并保存登录凭证")}</>}
        </button>
      </div>
    </div>
  )
}
