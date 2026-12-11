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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [detail, setDetail] = useState<SecretMeta | null>(null)
  const [detailValues, setDetailValues] = useState<Record<string, string>>({})
  const [detailLoading, setDetailLoading] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [pending, setPending] = useState<SecretMeta | null>(null)
  const [busyId, setBusyId] = useState("")
  const [search, setSearch] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.secrets(), api.tasks()])
      .then(([secretList, taskList]) => {
        if (!active) return
        setSecrets(secretList)
        setTasks(taskList)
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

  const fieldKey = (secret: SecretMeta, key: string) => secret.id + ":" + key
  const isRevealed = (secret: SecretMeta, key: string) => !!revealed[fieldKey(secret, key)]

  const toggleReveal = (secret: SecretMeta, key: string) => {
    const id = fieldKey(secret, key)
    setRevealed((current) => ({ ...current, [id]: !current[id] }))
  }

  const copyValue = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      notify("已复制到剪贴板")
    } catch {
      notify("复制失败，请手动选择文本")
    }
  }

  const openDetail = async (secret: SecretMeta) => {
    setDetail(secret)
    setDetailValues({})
    setRevealed({})
    setDetailLoading(true)
    try {
      const values = await api.secretValues(secret.id)
      setDetailValues(values)
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setDetailLoading(false)
    }
  }

  const closeEditor = () => { setEditing(null); onRefresh() }

  const remove = async () => {
    if (!pending) return
    setBusyId(pending.id)
    try {
      await api.deleteSecret(pending.id)
      notify("登录信息已删除")
      setPending(null)
      if (detail?.id === pending.id) setDetail(null)
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
      setPending(null)
    } finally {
      setBusyId("")
    }
  }

  return (
    <main className="page">
      <PageHeader
        title="登录信息"
        subtitle={secrets.length > 0 ? `${secrets.length} 组登录信息 · 加密保存，运行时自动带入` : "保存站点的登录信息"}
        search={{ value: search, onChange: setSearch, placeholder: "搜索名称或字段" }}
        actions={<button className="btn btn-primary" type="button" onClick={() => setEditing("new")}><PlusIcon />添加登录信息</button>}
      />

      <div className="guide-strip">
        <strong>这里保存什么？</strong>
        <span>网站要求的 Cookie、账号密码或访问令牌。新建任务时直接填写也会自动存到这里，之后可以重复使用；内容加密保存，不会写进运行日志。</span>
      </div>

      {loading ? <TableSkeleton columns={[2, 2, 2]} rows={4} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : secrets.length === 0 ? (
        <EmptyState text="还没有保存登录信息" actionLabel="添加登录信息" onAction={() => setEditing("new")} />
      ) : visible.length === 0 ? (
        <EmptyState text="没有匹配的登录信息" actionLabel="清除搜索" onAction={() => setSearch("")} />
      ) : (
        <div className="secret-card-list">
          {visible.map((secret) => {
            const used = referenced(secret)
            return (
              <article className="secret-card" key={secret.id}>
                <header className="secret-card-head">
                  <div className="secret-card-title">
                    <button className="row-link secret-name" type="button" onClick={() => void openDetail(secret)}>{secret.name}</button>
                    <span className="secret-card-meta">
                      {secret.keys.length} 个字段 · {used.length > 0 ? `${used.length} 个任务在用` : "未被任务引用"} · 更新于 {formatTime(secret.updatedAt)}
                    </span>
                  </div>
                  <div className="cell-actions">
                    <button className="btn btn-text" type="button" onClick={() => void openDetail(secret)}>查看详情</button>
                    <button className="btn btn-icon" type="button" aria-label="编辑登录信息" title="编辑登录信息" onClick={() => setEditing(secret.id)}><PencilIcon /></button>
                    <button className="btn btn-icon" type="button" aria-label="删除登录信息" title="删除登录信息" disabled={busyId === secret.id} onClick={() => setPending(secret)}><TrashIcon /></button>
                  </div>
                </header>

                <p className="secret-card-preview">
                  {secret.keys.length === 0 ? "还没有字段" : "包含：" + secret.keys.map((key) => describeSecretKey(key)).join("、")}
                </p>
              </article>
            )
          })}
        </div>
      )}

      {detail ? (
        <Drawer title={detail.name} className="drawer--secret" wide onClose={() => setDetail(null)}>
          <div className="meta meta--grid">
            <div className="meta-row"><span className="meta-key">字段数量</span><span className="meta-value tabular">{detail.keys.length}</span></div>
            <div className="meta-row"><span className="meta-key">被引用任务</span><span className="meta-value tabular">{referenced(detail).length}</span></div>
            <div className="meta-row"><span className="meta-key">更新时间</span><span className="meta-value">{formatTime(detail.updatedAt)}</span></div>
          </div>

          <section className="form-section">
            <h2 className="section-title">字段与值</h2>
            <p className="section-note">点某一行的眼睛只显示这一项；值来自加密登录信息，可随时查看或复制。</p>
            {detailLoading ? (
              <p className="field-help">正在读取登录信息…</p>
            ) : detail.keys.length === 0 ? (
              <p className="cell-muted">还没有字段，点「编辑登录信息」添加。</p>
            ) : (
              <div className="secret-value-list secret-value-list--detail">
                {detail.keys.map((key) => {
                  const value = detailValues[key] ?? ""
                  const shown = isRevealed(detail, key)
                  return (
                    <div className="secret-value-row" key={key}>
                      <div className="secret-value-label">
                        <strong>{describeSecretKey(key)}</strong>
                        <code>{key}</code>
                      </div>
                      <div className={"secret-value-text" + (shown ? " is-revealed" : "")}>
                        {shown ? (value || "（空）") : maskSecretValue(value)}
                      </div>
                      <div className="secret-value-actions">
                        <button
                          className="btn btn-icon"
                          type="button"
                          aria-label={shown ? "隐藏 " + describeSecretKey(key) : "显示 " + describeSecretKey(key)}
                          title={shown ? "隐藏这一项" : "显示这一项"}
                          onClick={() => toggleReveal(detail, key)}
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
            )}
          </section>

          <section className="form-section">
            <h2 className="section-title">被哪些任务使用</h2>
            {referenced(detail).length === 0 ? (
              <p className="field-help">还没有任务使用这个登录信息。</p>
            ) : (
              <div className="chip-row">
                {referenced(detail).map((task) => (
                  <button className="chip chip-link" type="button" key={task.id} onClick={() => navigate({ name: "tasks" })}>{task.name}</button>
                ))}
              </div>
            )}
          </section>

          <div className="drawer-sticky-actions">
            <button className="btn btn-text" type="button" onClick={() => setDetail(null)}>关闭</button>
            <button className="btn btn-primary" type="button" onClick={() => { setDetail(null); setEditing(detail.id) }}><PencilIcon />编辑登录信息</button>
          </div>
        </Drawer>
      ) : null}

      {editing !== null ? (
        <Drawer title={editing === "new" ? "添加登录信息" : "编辑登录信息"} className="drawer--secret" wide onClose={closeEditor}>
          <SecretForm id={editing === "new" ? undefined : editing} tasks={tasks} notify={notify} onDone={closeEditor} onCancel={closeEditor} />
        </Drawer>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title="删除登录信息"
          description={referenced(pending).length > 0
            ? "以下任务使用该登录信息：" + referenced(pending).map((task) => task.name).join("、") + "。删除后这些任务将无法读取登录信息，请确认继续。"
            : "删除后无法恢复，请确认继续。"}
          confirmLabel="删除"
          onConfirm={() => void remove()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </main>
  )
}
