import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import { MoreIcon } from "../icons"

export interface MenuItem {
  label: string
  onClick: () => void
}

export function RowMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const wrapRef = useRef<HTMLDivElement>(null)

  const toggle = () => {
    if (!open && wrapRef.current) {
      const rect = wrapRef.current.getBoundingClientRect()
      setPosition({
        top: rect.bottom + 4,
        left: Math.max(8, Math.min(rect.right - 160, window.innerWidth - 176))
      })
    }
    setOpen((current) => !current)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    const onLayout = () => setOpen(false)
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    window.addEventListener("scroll", onLayout, true)
    window.addEventListener("resize", onLayout)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("scroll", onLayout, true)
      window.removeEventListener("resize", onLayout)
    }
  }, [open])

  return (
    <div className="row-more-wrap" ref={wrapRef}>
      <button
        className="btn btn-icon"
        type="button"
        aria-label={t("更多操作")}
        aria-expanded={open}
        onClick={toggle}
      >
        <MoreIcon />
      </button>
      {open ? (
        <div className="menu" role="menu" style={position}>
          {items.map((item) => (
            <button
              className="menu-item"
              role="menuitem"
              key={item.label}
              onClick={() => {
                setOpen(false)
                item.onClick()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
