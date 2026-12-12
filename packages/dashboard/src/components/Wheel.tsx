import { useEffect, useRef } from "react"

export interface WheelOption {
  value: number | string
  label: string
}

const ITEM_H = 34

function nearestIndex(scrollTop: number, count: number): number {
  return Math.max(0, Math.min(count - 1, Math.round(scrollTop / ITEM_H)))
}

/**
 * 滚筒选择器：滚动吸附 + 中间高亮带。
 * 只在滚动停下来后回调，避免拖动过程中频繁改值。
 */
export function Wheel({
  options,
  value,
  onChange,
  label,
  className
}: {
  options: WheelOption[]
  value: number | string
  onChange: (value: number | string) => void
  label: string
  className?: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const settling = useRef(false)
  const index = Math.max(0, options.findIndex((option) => option.value === value))

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const target = index * ITEM_H
    if (Math.abs(element.scrollTop - target) < 2) return
    settling.current = true
    element.scrollTo({ top: target, behavior: "smooth" })
    const settled = window.setTimeout(() => {
      settling.current = false
    }, 260)
    return () => window.clearTimeout(settled)
  }, [index])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const handleScroll = () => {
    if (settling.current) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const element = scrollRef.current
      if (!element) return
      const next = options[nearestIndex(element.scrollTop, options.length)]
      if (next && next.value !== value) onChange(next.value)
    }, 90)
  }

  const move = (delta: number) => {
    const next = options[Math.max(0, Math.min(options.length - 1, index + delta))]
    if (next) onChange(next.value)
  }

  const select = (option: WheelOption) => {
    if (option.value !== value) onChange(option.value)
  }

  return (
    <div className={"wheel" + (className ? ` ${className}` : "")}>
      <div
        className="wheel-scroll"
        ref={scrollRef}
        role="listbox"
        aria-label={label}
        tabIndex={0}
        onScroll={handleScroll}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") {
            event.preventDefault()
            move(-1)
          } else if (event.key === "ArrowDown") {
            event.preventDefault()
            move(1)
          }
        }}
      >
        <div className="wheel-spacer" aria-hidden="true" />
        {options.map((option) => (
          <button
            type="button"
            role="option"
            aria-selected={option.value === value}
            key={option.value}
            className={"wheel-item" + (option.value === value ? " is-active" : "")}
            onClick={() => select(option)}
          >
            {option.label}
          </button>
        ))}
        <div className="wheel-spacer" aria-hidden="true" />
      </div>
      <span className="wheel-band" aria-hidden="true" />
    </div>
  )
}

export const WHEEL_ITEM_HEIGHT = ITEM_H
