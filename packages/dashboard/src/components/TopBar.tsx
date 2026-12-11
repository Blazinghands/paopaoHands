import type { ReactNode } from "react"
import { SearchField } from "./Fields"

export function PageHeader({
  title,
  subtitle,
  back,
  search,
  actions
}: {
  title: string
  subtitle?: string
  back?: { label: string; onClick: () => void }
  search?: { value: string; onChange: (value: string) => void; placeholder: string }
  actions?: ReactNode
}) {
  return (
    <div className="page-head">
      <div className="page-heading">
        {back ? (
          <button className="back-btn" type="button" onClick={back.onClick}>
            <span aria-hidden="true">←</span>{back.label}
          </button>
        ) : null}
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      <div className="page-actions">
        {search ? <SearchField value={search.value} onChange={search.onChange} placeholder={search.placeholder} /> : null}
        {actions}
      </div>
    </div>
  )
}
