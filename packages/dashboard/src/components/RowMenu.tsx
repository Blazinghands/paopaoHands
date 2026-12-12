import { t } from "../i18n"
import { createPortal } from "react-dom"
import { MoreIcon } from "../icons"
import { useAnchoredMenu } from "./useAnchoredMenu"

export interface MenuItem {
  label: string
  onClick: () => void
}

export function RowMenu({ items }: { items: MenuItem[] }) {
  const { open, setOpen, toggle, position, wrapRef, menuRef } = useAnchoredMenu(items.length)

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
