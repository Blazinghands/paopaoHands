import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent, WheelEvent as ReactWheelEvent, ClipboardEvent as ReactClipboardEvent } from "react"
import { api, errorMessage, subscribeLoginFrames } from "../api"
import { Modal } from "./Dialog"
import { SecretForm } from "./SecretForm"
import { CheckIcon, ChevronLeftIcon, ExternalIcon, KeyIcon, RefreshIcon, SpinnerIcon } from "../icons"
import type { LoginCaptureResult, LoginFrame, LoginSessionInfo, Notify, Task } from "../types"
import { credentialExpiryInfo, formatTime, taskSiteUrl } from "../utils"

type Phase = "consent" | "auto" | "manual" | "done"

// 延迟关闭登录会话：React 严格模式会立刻重挂载，立即关闭会把刚创建的会话误关掉。
const pendingSessionCloses = new Map<string, number>()

export function LoginRecoveryActions({
  taskId,
  taskName,
  targetUrl,
  notify,
  onRecovered,
  onRerun,
  small = false
}: {
  taskId: string
  taskName?: string
  targetUrl?: string | null
  notify: Notify
  onRecovered?: () => void
  onRerun?: () => void
  small?: boolean
}) {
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
      notify(t("登录信息已更新，可以重新运行任务了"))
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
    notify(t("已自动获取并保存登录凭证"))
    onRecovered?.()
  }

  const sizeClass = small ? " btn-sm" : ""
  const captureExpiry = credentialExpiryInfo(captureResult?.expiresAt)

  return (
    <>
      <span className="login-recovery-actions" onClick={(event) => event.stopPropagation()}>
        {resolvedTargetUrl ? (
          <a
            className={"btn" + sizeClass + " btn-secondary login-site-link"}
            href={resolvedTargetUrl}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalIcon />{t("前往目标网站")}
          </a>
        ) : null}
        <button className={"btn" + sizeClass + " btn-primary"} type="button" onClick={openNow}>
          <KeyIcon />{t("修复登录信息")}
        </button>
      </span>

      {open ? (
        <span className="login-recovery-modal" onClick={(event) => event.stopPropagation()}>
        <Modal
          title={t("修复登录信息")}
          onClose={close}
          wide
          className={"dialog--login" + (phase === "auto" ? " dialog--login-auto" : "")}
        >
          {phase === "consent" ? (
            <div className="login-recovery">
              <p className="login-recovery-lead">
                {t("本次运行失败，可能是登录信息过期或缺失。可以先打开目标网站确认，再选择让泡泡之手自动获取新的登录凭证，或自己手动填写。")}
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
                  {t("同意后，泡泡之手会在服务器里的浏览器打开目标网站登录页，并把页面画面显示在这里。你完成登录（输入账号密码或扫码）后，系统会自动读取账号、密码和 Cookie，加密保存到该任务的登录信息。账号密码和 Cookie 只保存在你自己的服务器里。")}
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
                {t("已关闭自动获取。请在下面手动填写这个任务的登录信息（例如 Cookie、账号密码），保存后会关联到这个任务。")}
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
                  <p>{t("新的登录信息已经加密保存到这个任务，下次自动运行会直接使用。")}</p>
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
  const [frame, setFrame] = useState<LoginFrame | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<"" | "capture" | "nav">("")
  const [textInput, setTextInput] = useState("")
  const [viewerReady, setViewerReady] = useState(false)
  const viewerRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLCanvasElement>(null)
  const drawSeqRef = useRef(0)
  const lastDrawnRef = useRef(0)
  const dragRef = useRef<{ startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null>(null)
  const actionQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingTextRef = useRef("")
  const textTimerRef = useRef<number | undefined>(undefined)
  const streamFrameSeenRef = useRef(false)
  const wheelPendingRef = useRef<{ x: number; y: number; deltaY: number } | null>(null)
  const wheelTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    streamFrameSeenRef.current = false
    drawSeqRef.current = 0
    lastDrawnRef.current = 0
    const applyFrame = (next: LoginFrame, fromStream: boolean) => {
      if (fromStream) streamFrameSeenRef.current = true
      const seq = ++drawSeqRef.current
      const loader = new Image()
      loader.decoding = "async"
      loader.onload = () => {
        if (seq < lastDrawnRef.current) return
        const canvas = screenRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        if (canvas.width !== next.width || canvas.height !== next.height) {
          canvas.width = next.width
          canvas.height = next.height
        }
        lastDrawnRef.current = seq
        ctx.drawImage(loader, 0, 0, canvas.width, canvas.height)
      }
      loader.src = next.image
      setFrame(next)
      setError("")
    }
    const unsubscribe = subscribeLoginFrames(session.id, {
      onFrame: (next) => applyFrame(next, true),
      onError: (message) => setError(message)
    })
    // 画面流迟迟没有画面时退化为轮询，流恢复后自动停止
    const startedAt = Date.now()
    const fallback = window.setInterval(() => {
      if (streamFrameSeenRef.current || Date.now() - startedAt < 1200) return
      void api.loginFrame(session.id).then((next) => {
        if (!streamFrameSeenRef.current) applyFrame(next, false)
      }).catch(() => undefined)
    }, 1000)
    return () => {
      unsubscribe()
      window.clearInterval(fallback)
      drawSeqRef.current += 1
      lastDrawnRef.current = drawSeqRef.current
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
      const timer = window.setTimeout(() => {
        pendingSessionCloses.delete(session.id)
        void api.closeLoginSession(session.id)
      }, 700)
      pendingSessionCloses.set(session.id, timer)
    }
  }, [session.id])

  const runAction = (action: Record<string, unknown>) => {
    actionQueueRef.current = actionQueueRef.current
      .then(async () => {
        try {
          await api.loginAction(session.id, action)
        } catch (cause) {
          setError(errorMessage(cause))
        }
      })
      .catch(() => undefined)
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
    const width = frame?.width ?? 1240
    const height = frame?.height ?? 780
    return {
      x: Math.round(Math.max(0, Math.min(width, ((clientX - rect.left) / rect.width) * width))),
      y: Math.round(Math.max(0, Math.min(height, ((clientY - rect.top) / rect.height) * height)))
    }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event.clientX, event.clientY)
    if (!point) return
    flushWheel()
    viewerRef.current?.focus()
    dragRef.current = { startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, moved: false }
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
    if (Math.hypot(point.x - drag.startX, point.y - drag.startY) > 8) drag.moved = true
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    const point = pointFromEvent(event.clientX, event.clientY) ?? { x: drag.lastX, y: drag.lastY }
    flushText()
    if (drag.moved) {
      runAction({ type: "drag", fromX: drag.startX, fromY: drag.startY, toX: point.x, toY: point.y })
    } else {
      runAction({ type: "click", x: point.x, y: point.y })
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

  const currentUrl = frame?.url || session.url || siteUrl
  const title = frame?.title || session.title || t("登录页面")
  const inputDisabled = busy === "capture"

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
        {frame ? (
          <canvas
            ref={screenRef}
            className="remote-login-screen"
            aria-label={t("目标网站登录画面")}
            width={frame.width}
            height={frame.height}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { dragRef.current = null }}
            onWheel={onWheel}
          />
        ) : (
          <div className="remote-login-loading">
            <SpinnerIcon />
            <span>{t("正在打开目标网站登录页…")}</span>
          </div>
        )}
        {!viewerReady && frame ? (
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
        <button className="btn btn-primary" type="button" disabled={busy === "capture" || !frame} onClick={() => void saveCaptured()}>
          {busy === "capture" ? <><SpinnerIcon />{t("正在读取并保存…")}</> : <><KeyIcon />{t("我已完成登录，读取并保存登录凭证")}</>}
        </button>
      </div>
    </div>
  )
}
