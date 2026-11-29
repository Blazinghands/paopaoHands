import { useEffect, useRef } from "react"
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, RefObject } from "react"

/**
 * 所有浮层共用的行为：点遮罩退出、Escape 只关最上层、打开时锁定 body 滚动、
 * 关闭时按嵌套计数恢复，以及只让最上层浮层接管 Tab 焦点循环。
 */
interface OverlayEntry {
  close: () => void
}

const stack: OverlayEntry[] = []
let escapeListening = false
let lockCount = 0
let previousOverflow = ""

function handleEscape(event: KeyboardEvent): void {
  if (event.key !== "Escape") return
  const top = stack[stack.length - 1]
  if (!top) return
  event.preventDefault()
  // 捕获阶段先处理浮层，避免同一次 Escape 同时关掉底层的行内菜单。
  event.stopPropagation()
  top.close()
}

function trapFocus<T extends HTMLElement>(event: ReactKeyboardEvent<T>, ref: RefObject<T | null>): void {
  if (event.key !== "Tab") return
  const root = ref.current
  if (!root) return
  const focusable = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
    )
  )
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

export function useOverlay<T extends HTMLElement = HTMLElement>(onClose: () => void): {
  surfaceRef: RefObject<T | null>
  onOverlayClick: (event: ReactMouseEvent<HTMLElement>) => void
  onSurfaceKeyDown: (event: ReactKeyboardEvent<T>) => void
} {
  const surfaceRef = useRef<T | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const entryRef = useRef<OverlayEntry | null>(null)

  useEffect(() => {
    const entry: OverlayEntry = { close: () => closeRef.current() }
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    entryRef.current = entry
    stack.push(entry)

    if (!escapeListening) {
      escapeListening = true
      window.addEventListener("keydown", handleEscape, true)
    }
    if (lockCount === 0) previousOverflow = document.body.style.overflow
    lockCount += 1
    document.body.style.overflow = "hidden"

    surfaceRef.current
      ?.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
      )
      ?.focus()

    return () => {
      const index = stack.indexOf(entry)
      if (index >= 0) stack.splice(index, 1)
      if (stack.length === 0 && escapeListening) {
        escapeListening = false
        window.removeEventListener("keydown", handleEscape, true)
      }
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) document.body.style.overflow = previousOverflow
      if (entryRef.current === entry) entryRef.current = null
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  const onOverlayClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) closeRef.current()
  }

  const onSurfaceKeyDown = (event: ReactKeyboardEvent<T>) => {
    if (stack[stack.length - 1] !== entryRef.current) return
    trapFocus(event, surfaceRef)
  }

  return { surfaceRef, onOverlayClick, onSurfaceKeyDown }
}
