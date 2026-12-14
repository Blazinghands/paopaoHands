import { useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, RefObject } from "react"

const MARGIN = 12
const MOVE_THRESHOLD = 4

/**
 * 让弹层可以被标题栏拖动，并限制在视口内。
 * 触摸设备不启用，避免与滚动冲突。
 */
export function useDraggable<T extends HTMLElement>(ref: RefObject<T | null>) {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{
    pointerX: number
    pointerY: number
    originX: number
    originY: number
    minX: number
    maxX: number
    minY: number
    maxY: number
    moved: boolean
  } | null>(null)
  const suppressClick = useRef(false)

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.pointerType === "touch") return
    const target = event.target as HTMLElement | null
    if (target?.closest("button, a, input, textarea, select, [data-no-drag]")) return
    const element = ref.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const minX = MARGIN - rect.left + offset.x
    const maxX = window.innerWidth - MARGIN - rect.right + offset.x
    const minY = MARGIN - rect.top + offset.y
    const maxY = window.innerHeight - MARGIN - rect.bottom + offset.y
    drag.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      originX: offset.x,
      originY: offset.y,
      minX: minX > maxX ? offset.x : minX,
      maxX: minX > maxX ? offset.x : maxX,
      minY: minY > maxY ? offset.y : minY,
      maxY: minY > maxY ? offset.y : maxY,
      moved: false
    }
    suppressClick.current = false
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* 合成事件或不支持指针捕获时仍允许拖动 */
    }
    setDragging(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current
    if (!state) return
    const dx = event.clientX - state.pointerX
    const dy = event.clientY - state.pointerY
    if (!state.moved && Math.abs(dx) + Math.abs(dy) > MOVE_THRESHOLD) state.moved = true
    if (!state.moved) return
    setOffset({
      x: clamp(state.originX + dx, state.minX, state.maxX),
      y: clamp(state.originY + dy, state.minY, state.maxY)
    })
  }

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current
    if (!state) return
    drag.current = null
    setDragging(false)
    if (state.moved) {
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        /* 指针已释放 */
      }
    }
  }

  return {
    dragging,
    suppressClick,
    style: offset.x === 0 && offset.y === 0 ? undefined : { transform: `translate(${offset.x}px, ${offset.y}px)` },
    headProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag
    }
  }
}
