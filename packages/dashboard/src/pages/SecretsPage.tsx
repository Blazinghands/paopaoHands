import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Drawer } from "../components/Dialog"
import { SecretForm } from "../components/SecretForm"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { PencilIcon, PlusIcon, TrashIcon } from "../icons"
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
        secret.keys.some((key) => key.toLowerCase().includes(term)))
    : secrets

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
        search={{ value: search, onChange: setSearch, placeholder: "搜索" }}
        actions={<button className="btn btn-primary" type="button" onClick={() => setEditing("new")}><PlusIcon />新建凭证</button>}
      />

      {loading ? <TableSkeleton columns={[2, 2, 3, 2, 2]} rows={4} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : secrets.length === 0 ? (
        <EmptyState text="暂无凭证" actionLabel="新建凭证" onAction={() => setEditing("new")} />
      ) : visible.length === 0 ? (
        <EmptyState text="没有匹配的凭证" actionLabel="清除搜索" onAction={() => setSearch("")} />
      ) : (
        <div className="table-wrap">
          <table className="data-table data-table--secrets">
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">脱敏键</th>
                <th scope="col">被引用任务</th>
                <th scope="col">更新时间</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((secret) => {
                const used = referenced(secret)
                return (
                  <tr key={secret.id}>
                    <td className="cell-name"><span className="cell-main">{secret.name}</span></td>
                    <td>
                      <div className="chip-row">
                        {secret.keys.length === 0 ? <span className="cell-muted">—</span> : secret.keys.map((key) => (
                          <span className="chip" key={key}><span className="masked">••••</span> {key}</span>
                        ))}
                      </div>
                    </td>
                    <td>
                      {used.length === 0 ? <span className="cell-muted">未被引用</span> : (
                        <div className="chip-row">
                          {used.map((task) => (
                            <button className="chip chip-link" type="button" key={task.id} onClick={() => navigate({ name: "tasks" })}>{task.name}</button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="cell-time">{formatTime(secret.updatedAt)}</td>
                    <td>
                      <div className="cell-actions">
                        <button className="btn btn-icon" type="button" aria-label="编辑凭证" title="编辑凭证" onClick={() => setEditing(secret.id)}><PencilIcon /></button>
                        <button className="btn btn-icon" type="button" aria-label="删除凭证" title="删除凭证" disabled={busyId === secret.id} onClick={() => setPending(secret)}><TrashIcon /></button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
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
