import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Drawer } from "../components/Dialog"
import { SecretForm } from "../components/SecretForm"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { CopyIcon, EyeIcon, EyeOffIcon, PencilIcon, PlusIcon, TrashIcon } from "../icons"
import { describeSecretKey, maskSecretValue } from "../secretFields"
import type { Navigate, Notify, SecretMeta, Task } from "../types"
import { formatTime } from "../utils"

export function SecretsPage({
  version,
  navigate,
  notify,
  onRefresh
}: {
  version: number
  navigate: Navigate
  notify: Notify
  onRefresh: () => void
}) {
  const [secrets, setSecrets] = useState<SecretMeta[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [values, setValues] = useState<Record<string, Record<string, string>>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [pending, setPending] = useState<SecretMeta | null>(null)
  const [busyId, setBusyId] = useState("")
  const [search, setSearch] = useState("")
  const [revealed, setRevealed] = useState<string[]>([])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.secrets(), api.tasks()])
      .then(async ([secretList, taskList]) => {
        if (!active) return
        setSecrets(secretList)
        setTasks(taskList)
        const loaded = await Promise.all(secretList.map(async (secret) => {
          try {
            const secretValues = await api.secretValues(secret.id)
            return [secret.id, secretValues] as const
          } catch {
            return [secret.id, {}] as const
          }
        }))
        if (!active) return
        setValues(Object.fromEntries(loaded))
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [version])

  const referenced = (secret: SecretMeta) => tasks.filter((task) => task.secretId === secret.id)

  const term = search.trim().toLowerCase()
  const visible = term
    ? secrets.filter((secret) =>
        secret.name.toLowerCase().includes(term) ||
        secret.keys.some((key) => key.toLowerCase().includes(term) ||
          describeSecretKey(key).toLowerCase().includes(term)))
    : secrets

  const toggleReveal = (id: string) => {
    setRevealed((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  const copyValue = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      notify("已复制到剪贴板")
    } catch {
      notify("复制失败，请手动选择文本")
    }
  }

  const remove = async () => {
    if (!pending) return
    setBusyId(pending.id)
    try {
      await api.deleteSecret(pending.id)
      notify("凭证已删除")
      setPending(null)
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
      setPending(null)
    } finally {
      setBusyId("")
    }
  }

  const closeEditor = () => { setEditing(null); onRefresh() }

  return (
    <main className="page">
      <PageHeader
        title="凭证库"
        search={{ value: search, onChange: setSearch, placeholder: "搜索名称或字段" }}
        actions={<button className="btn btn-primary" type="button" onClick={() => setEditing("new")}><PlusIcon />新建凭证</button>}
      />

      {loading ? <TableSkeleton columns={[2, 2, 3, 2, 2]} rows={4} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : secrets.length === 0 ? (
        <EmptyState text="暂无凭证" actionLabel="新建凭证" onAction={() => setEditing("new")} />
      ) : visible.length === 0 ? (
        <EmptyState text="没有匹配的凭证" actionLabel="清除搜索" onAction={() => setSearch("")} />
      ) : (
        <div className="secret-card-list">
          {visible.map((secret) => {
            const used = referenced(secret)
            const shown = revealed.includes(secret.id)
            const secretValues = values[secret.id]
            return (
              <article className="secret-card" key={secret.id}>
                <header className="secret-card-head">
                  <div className="secret-card-title">
                    <h2>{secret.name}</h2>
                    <span className="secret-card-meta">{secret.keys.length} 个字段 · 更新于 {formatTime(secret.updatedAt)}</span>
                  </div>
                  <div className="cell-actions">
                    <button
                      className="btn btn-icon"
                      type="button"
                      aria-label={shown ? "隐藏全部值" : "显示全部值"}
                      title={shown ? "隐藏全部值" : "显示全部值"}
                      onClick={() => toggleReveal(secret.id)}
                    >
                      {shown ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                    <button className="btn btn-icon" type="button" aria-label="编辑凭证" title="编辑凭证" onClick={() => setEditing(secret.id)}><PencilIcon /></button>
                    <button className="btn btn-icon" type="button" aria-label="删除凭证" title="删除凭证" disabled={busyId === secret.id} onClick={() => setPending(secret)}><TrashIcon /></button>
                  </div>
                </header>

                <div className="secret-value-list">
                  {secret.keys.length === 0 ? <p className="cell-muted">还没有字段</p> : secret.keys.map((key) => {
                    const value = secretValues?.[key] ?? ""
                    return (
                      <div className="secret-value-row" key={key}>
                        <div className="secret-value-label">
                          <strong>{describeSecretKey(key)}</strong>
                          <code>{key}</code>
                        </div>
                        <div className={"secret-value-text" + (shown ? " is-revealed" : "")}>
                          {secretValues === undefined ? "读取中…" : shown ? (value || "（空）") : maskSecretValue(value)}
                        </div>
                        <div className="secret-value-actions">
                          <button
                            className="btn btn-icon"
                            type="button"
                            aria-label={shown ? "隐藏 " + describeSecretKey(key) : "显示 " + describeSecretKey(key)}
                            title={shown ? "隐藏" : "显示"}
                            onClick={() => toggleReveal(secret.id)}
                          >
                            {shown ? <EyeOffIcon /> : <EyeIcon />}
                          </button>
                          <button
                            className="btn btn-icon"
                            type="button"
                            aria-label={"复制 " + describeSecretKey(key)}
                            title="复制"
                            disabled={!value}
                            onClick={() => void copyValue(value)}
                          >
                            <CopyIcon />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <footer className="secret-card-foot">
                  <span className="secret-foot-label">被引用任务</span>
                  {used.length === 0 ? <span className="cell-muted">未被引用</span> : (
                    <div className="chip-row">
                      {used.map((task) => (
                        <button className="chip chip-link" type="button" key={task.id} onClick={() => navigate({ name: "tasks" })}>{task.name}</button>
                      ))}
                    </div>
                  )}
                </footer>
              </article>
            )
          })}
        </div>
      )}

      {editing !== null ? (
        <Drawer title={editing === "new" ? "新建凭证" : "编辑凭证"} className="drawer--secret" wide onClose={closeEditor}>
          <SecretForm id={editing === "new" ? undefined : editing} tasks={tasks} notify={notify} onDone={closeEditor} onCancel={closeEditor} />
        </Drawer>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title="删除凭证"
          description={referenced(pending).length > 0
            ? "以下任务使用该凭证：" + referenced(pending).map((task) => task.name).join("、") + "。删除后这些任务将无法读取凭证，请确认继续。"
            : "删除后无法恢复，请确认继续。"}
          confirmLabel="删除"
          onConfirm={() => void remove()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </main>
  )
}
