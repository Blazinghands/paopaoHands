import { t } from "../i18n"
import { createPortal } from "react-dom"
import { ChevronDownIcon, PlayIcon, SpinnerIcon } from "../icons"
import type { BatchFilter } from "../types"
import { useAnchoredMenu } from "./useAnchoredMenu"

export function RunAllButton({
  onRun,
  busy = false
}: {
  onRun: (filter: BatchFilter) => void
  busy?: boolean
}) {
  const options: Array<{ value: BatchFilter; label: string }> = [
    { value: "all", label: t("全部任务") },
    { value: "enabled", label: t("已启用的任务") },
    { value: "failed", label: t("上次失败的任务") }
  ]
  const { open, setOpen, toggle, position, wrapRef, menuRef } = useAnchoredMenu(options.length)

  return (
    <div className="btn-group" ref={wrapRef}>
      <button
        className="btn btn-aurora btn-run-quiet"
        type="button"
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={toggle}
      >
        {busy ? <SpinnerIcon /> : <PlayIcon />}
        {t("一键运行")}<ChevronDownIcon className="caret" />
      </button>
      {open
        ? createPortal(
            <div className="menu menu--floating" role="menu" ref={menuRef} style={position}>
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
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
