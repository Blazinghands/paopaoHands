import { t } from "../i18n"
export function LoadingRows({
  count = 4,
  columns = [3, 2, 2, 1]
}: {
  count?: number
  columns?: number[]
}) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-row" key={index}>
          {columns.map((weight, column) => (
            <span className="skeleton-bar" key={column} style={{ flex: weight }} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** 按真实列宽铺排的表格骨架；每条为 48px 行高，纯 opacity 呼吸。 */
export function TableSkeleton({ columns, rows = 5 }: { columns: number[]; rows?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      <div className="skeleton-row skeleton-head">
        {columns.map((weight, index) => (
          <span className="skeleton-bar" key={index} style={{ flex: weight }} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div className="skeleton-row" key={row}>
          {columns.map((weight, index) => (
            <span className="skeleton-bar" key={index} style={{ flex: weight }} />
          ))}
        </div>
      ))}
    </div>
  )
}

export function EmptyState({
  text,
  actionLabel,
  onAction
}: {
  text: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="state-line state-empty">
      <span>{text}</span>
      <button className="btn btn-text" type="button" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  )
}

export function ErrorState({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="state-error" role="alert">
      <span>{t("数据未能加载")}</span>
      <span className="state-hint">{text}</span>
      <button className="btn btn-text" type="button" onClick={onRetry}>
        {t("重试")}</button>
    </div>
  )
}
