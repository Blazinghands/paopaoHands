import { t } from "../i18n"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { MoreIcon } from "../icons"

export interface MenuItem {
  label: string
  onClick: () => void
}

export function RowMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const toggle = () => {
    if (!open && wrapRef.current) {
      const rect = wrapRef.current.getBoundingClientRect()
      const height = items.length * 34 + 12
      const top = rect.bottom + 4 + height > window.innerHeight - 8
        ? Math.max(8, rect.top - height - 4)
        : rect.bottom + 4
      setPosition({
        top,
        left: Math.max(8, Math.min(rect.right - 172, window.innerWidth - 180))
      })
    }
    setOpen((current) => !current)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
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
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <MoreIcon />
      </button>
      {open
        ? createPortal(
            <div className="menu menu--floating" role="menu" ref={menuRef} style={position}>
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
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
