import { t } from "../i18n"
import type { ReactNode } from "react"
import type { FieldDescriptor, TaskMode } from "../types"
import { asString } from "../utils"
import { CheckIcon, CrossIcon, MinusIcon, PauseIcon, PlayIcon, SearchIcon } from "../icons"

export type StatusKind = "idle" | "running" | "queued" | "success" | "failed" | "already"

export function Field({
  label,
  children,
  error,
  help,
  required = false,
  hint
}: {
  label: string
  children: ReactNode
  error?: string
  help?: string
  required?: boolean
  hint?: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {required ? <span className="required" aria-hidden="true"> *</span> : null}
      </span>
      {children}
      {help ? <span className="field-help">{help}</span> : null}
      {hint}
      {error ? (
        <span className="field-error" role="alert">{error}</span>
      ) : null}
    </label>
  )
}

export function DescriptorField({
  field,
  value,
  onChange,
  secretOptions,
  onSecretChange
}: {
  field: FieldDescriptor
  value: unknown
  onChange: (value: unknown) => void
  secretOptions?: Array<{ id: string; name: string }>
  onSecretChange?: (id: string) => void
}) {
  if (field.type === "boolean") {
    return (
      <label className="check-field">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{field.label}{field.required ? <span className="required"> *</span> : null}</span>
      </label>
    )
  }

  if (field.type === "select") {
    const options = field.options ?? []
    return (
      <Field label={field.label} required={field.required} help={field.help}>
        <select
          className="select"
          value={asString(value)}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">—</option>
          {options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </Field>
    )
  }

  const isSecret = field.type === "password"
  return (
    <Field label={field.label} required={field.required} help={field.help}>
      <input
        className="input"
        type={isSecret ? "password" : field.type === "number" ? "number" : "text"}
        value={asString(value)}
        placeholder={field.placeholder ?? ""}
        autoComplete={isSecret ? "off" : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {isSecret && secretOptions && secretOptions.length > 0 && onSecretChange ? (
        <select
          className="select"
          aria-label={t("从登录信息填充 {label}", { label: field.label })}
          defaultValue=""
          onChange={(event) => {
            if (event.target.value) onSecretChange(event.target.value)
            event.target.value = ""
          }}
        >
          <option value="">{t("从登录信息填充…")}</option>
          {secretOptions.map((secret) => (
            <option key={secret.id} value={secret.id}>{secret.name}</option>
          ))}
        </select>
      ) : null}
    </Field>
  )
}

function statusLabel(status: StatusKind): string {
  return {
    idle: t("未开始"),
    running: t("运行中"),
    queued: t("排队中"),
    success: t("成功"),
    failed: t("失败"),
    already: t("已签到")
  }[status]
}

export function StatusLabel({
  status,
  emphasis = false
}: {
  status: StatusKind
  emphasis?: boolean
}) {
  const icon =
    status === "success" ? <CheckIcon /> :
    status === "failed" ? <CrossIcon /> :
    status === "already" ? <MinusIcon /> :
    status === "queued" ? <span className="status-dot" aria-hidden="true" /> :
    status === "running" ? <PlayIcon /> :
    <PauseIcon />

  const tone =
    status === "success" || status === "already" ? "status--success" :
    status === "failed" ? "status--failed" :
    status === "queued" || status === "running" ? "status--running" : ""

  return (
    <span className={"status " + tone + (emphasis ? " is-emphasis" : "")}>
      {icon}
      <span>{statusLabel(status)}</span>
    </span>
  )
}

export function ModeBadge({ mode }: { mode: TaskMode }) {
  return <span className={"mode-text mode-text--" + mode}>{mode === "browser" ? t("浏览器") : "HTTP"}</span>
}

export function SearchField({
  value,
  onChange,
  placeholder
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <SearchIcon />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function Switch({
  label,
  checked,
  onChange,
  help
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  help?: string
}) {
  return (
    <label className="switch-row">
      <span className="field-label">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {help ? <span className="field-help">{help}</span> : null}
    </label>
  )
}
