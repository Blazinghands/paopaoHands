import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import { ChevronDownIcon, PlayIcon, SpinnerIcon } from "../icons"
import type { BatchFilter } from "../types"

export function RunAllButton({
  onRun,
  busy = false
}: {
  onRun: (filter: BatchFilter) => void
  busy?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false) }
    document.addEventListener("mousedown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const options: Array<{ value: BatchFilter; label: string }> = [
    { value: "all", label: t("全部任务") },
    { value: "enabled", label: t("已启用的任务") },
    { value: "failed", label: t("上次失败的任务") }
  ]

  return (
    <div className="btn-group" ref={wrapRef}>
      <button
        className="btn btn-secondary"
        type="button"
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
      >
        {busy ? <SpinnerIcon /> : <PlayIcon />}
        {t("一键运行")}<ChevronDownIcon className="caret" />
      </button>
      {open ? (
        <div className="menu menu--right" role="menu">
          {options.map((option) => (
            <button
              className="menu-item"
              role="menuitem"
              key={option.value}
              type="button"
              onClick={() => { setOpen(false); onRun(option.value) }}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
