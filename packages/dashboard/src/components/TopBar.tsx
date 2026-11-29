import type { ReactNode } from "react"
import { SearchField } from "./Fields"

export function PageHeader({
  title,
  back,
  search,
  actions
}: {
  title: string
  back?: { label: string; onClick: () => void }
  search?: { value: string; onChange: (value: string) => void; placeholder: string }
  actions?: ReactNode
}) {
  return (
    <div className="page-head">
      <div className="page-heading">
        <h1 className="page-title">{title}</h1>
      </div>
      <div className="page-actions">
        {search ? <SearchField value={search.value} onChange={search.onChange} placeholder={search.placeholder} /> : null}
        {actions}
      </div>
    </div>
  )
}
