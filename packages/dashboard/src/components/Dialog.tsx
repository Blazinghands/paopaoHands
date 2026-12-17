import { t } from "../i18n"
import { createPortal } from "react-dom"
import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { CloseIcon } from "../icons"
import { useDraggable } from "./useDraggable"
import { useOverlay } from "./useOverlay"

export function Modal({
  title,
  onClose,
  children,
  wide = false,
  className = ""
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  const { surfaceRef, onOverlayClick, onSurfaceKeyDown } = useOverlay<HTMLDivElement>(onClose)
  const drag = useDraggable(surfaceRef)

  return createPortal(
    <div
      className="overlay"
      onClick={(event) => {
        if (!drag.suppressClick.current) onOverlayClick(event)
      }}
    >
      <div
        className={"dialog" + (wide ? " dialog--wide" : "") + (className ? " " + className : "")}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        ref={surfaceRef}
        style={drag.style}
        onKeyDown={onSurfaceKeyDown}
      >
        <div className={"dialog-head is-draggable" + (drag.dragging ? " is-dragging" : "")} {...drag.headProps}>
          <h2 className="dialog-title">{title}</h2>
          <button className="btn btn-icon" type="button" aria-label={t("关闭")} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="dialog-content">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function Drawer({
  title,
  onClose,
  children,
  wide = false,
  className = ""
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  const { surfaceRef, onOverlayClick, onSurfaceKeyDown } = useOverlay<HTMLDivElement>(onClose)

  return createPortal(
    <div className="drawer-overlay" onClick={onOverlayClick}>
      <div
        className={"drawer" + (wide ? " drawer--wide" : "") + (className ? " " + className : "")}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        ref={surfaceRef}
        onKeyDown={onSurfaceKeyDown}
      >
        <div className="drawer-head">
          <h2 className="drawer-title">{title}</h2>
          <button className="btn btn-icon" type="button" aria-label={t("关闭")} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="drawer-content">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function CodeEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value
  }, [value])

  return (
    <pre className="code-editor">
      <code
        ref={ref}
        contentEditable
        role="textbox"
        aria-label={t("脚本代码")}
        aria-multiline="true"
        spellCheck={false}
        suppressContentEditableWarning
        onInput={(event) => onChange(event.currentTarget.textContent ?? "")}
      />
    </pre>
  )
}

export function CodeBlock({ value }: { value: string }) {
  return <pre className="logs">{value || "—"}</pre>
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel
}: {
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="dialog-body">{description}</p>
      <div className="dialog-actions">
        <button className="btn btn-text" type="button" onClick={onCancel}>
          {t("取消")}</button>
        <button className="btn btn-primary" type="button" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export function ConnectionDialog({
  token,
  onSave,
  onClose
}: {
  token: string
  onSave: (token: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(token)

  const save = () => onSave(value)

  return (
    <Modal title={t("连接设置")} onClose={onClose}>
      <label className="field">
        <span className="field-label">{t("令牌")}</span>
        <input
          className="input"
          type="password"
          value={value}
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save()
          }}
        />
      </label>
      <div className="dialog-actions">
        <button className="btn btn-text" type="button" onClick={onClose}>
          {t("取消")}</button>
        <button className="btn btn-primary" type="button" onClick={save}>
          {t("保存")}</button>
      </div>
    </Modal>
  )
}
