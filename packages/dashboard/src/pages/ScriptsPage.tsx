import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { CodeBlock, ConfirmDialog, Drawer } from "../components/Dialog"
import { ModeBadge, SearchField } from "../components/Fields"
import type { LogSource } from "../components/LogDrawer"
import { PromptDialog } from "../components/PromptDialog"
import { RowMenu } from "../components/RowMenu"
import { NewScriptDialog } from "../components/ScriptDialogs"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import type { WizardRequest } from "../components/TaskWizard"
import { PageHeader } from "../components/TopBar"
import { PlayIcon, PlusIcon, SparkIcon } from "../icons"
import type { FieldDescriptor, Notify, ScriptDescriptor, Task } from "../types"
import { fieldsDefaults, scriptCredentials, scriptFields } from "../utils"

type ModeFilter = "all" | "http" | "browser"

function fieldHint(field: FieldDescriptor): string {
  return field.help || field.placeholder || "—"
}

function FieldChips({ fields, limit = 3 }: { fields: FieldDescriptor[]; limit?: number }) {
  if (fields.length === 0) return <span className="cell-muted">—</span>
  return (
    <div className="field-list">
      {fields.slice(0, limit).map((field) => (
        <div className="field-line" key={field.key} title={field.key + "：" + fieldHint(field)}>
          <span className="field-line-label">{field.label || field.key}</span>
          <code className="field-line-key">{field.key}</code>
        </div>
      ))}
      {fields.length > limit ? <div className="field-more">还有 {fields.length - limit} 个字段，详情里看全部</div> : null}
    </div>
  )
}

function FieldTable({ fields, empty, secret = false }: { fields: FieldDescriptor[]; empty: string; secret?: boolean }) {
  if (fields.length === 0) return <p className="cell-muted">{empty}</p>
  return (
    <div className="table-wrap field-table-wrap">
      <table className="field-table">
        <thead>
          <tr>
            <th scope="col">字段</th>
            <th scope="col">名称</th>
            <th scope="col">必填</th>
            <th scope="col">说明</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field.key}>
              <td><code className="field-code">{field.key}</code></td>
              <td>{field.label || "—"}</td>
              <td><span className={"field-required" + (field.required ? " is-required" : "")}>{field.required ? "必填" : "可选"}</span></td>
              <td className="cell-muted">{secret ? (field.help || "加密保存，不会显示") : fieldHint(field)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ScriptsPage({
  version,
  notify,
  onRefresh,
  onOpenWizard,
  onOpenLog
}: {
  version: number
  notify: Notify
  onRefresh: () => void
  onOpenWizard: (request: WizardRequest) => void
  onOpenLog: (source: LogSource) => void
}) {
  const [scripts, setScripts] = useState<ScriptDescriptor[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all")
  const [detail, setDetail] = useState<ScriptDescriptor | null>(null)
  const [editing, setEditing] = useState<ScriptDescriptor | null>(null)
  const [copying, setCopying] = useState<ScriptDescriptor | null>(null)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<ScriptDescriptor | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [busyId, setBusyId] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.listScripts(), api.tasks()])
      .then(([scriptList, taskList]) => {
        if (!active) return
        setScripts(scriptList)
        setTasks(taskList)
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [version])

  const affected = (script: ScriptDescriptor) => tasks.filter((task) => task.scriptId === script.id)
  const usage = (script: ScriptDescriptor) => script.usageCount ?? affected(script).length

  const remove = async () => {
    if (!pending) return
    setBusyId(pending.id)
    try {
      await api.deleteScript(pending.id)
      notify("脚本已删除")
      setPending(null)
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
      setPending(null)
    } finally {
      setBusyId("")
    }
  }

  const trial = async (script: ScriptDescriptor) => {
    const fields = scriptFields(script)
    const missing = fields.filter((field) => field.required && String(fieldsDefaults(fields)[field.key] ?? "").trim() === "")
    if (missing.length > 0) {
      notify("该脚本有必填参数，请先在任务向导中填写")
      setDetail(null)
      onOpenWizard({ initialScriptId: script.id, initialStep: 2 })
      return
    }
    try {
      const result = await api.trialScript(script.id, { params: fieldsDefaults(fields) })
      onOpenLog({ trial: result, title: script.name + " 试运行" })
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const query = search.trim().toLowerCase()
  const visible = scripts.filter((script) => {
    if (modeFilter !== "all" && script.mode !== modeFilter) return false
    if (!query) return true
    return (
      script.name.toLowerCase().includes(query) ||
      script.summary.toLowerCase().includes(query) ||
      scriptFields(script).some((field) => field.key.toLowerCase().includes(query))
    )
  })

  const saved = () => onRefresh()

  return (
    <main className="page">
      <PageHeader
        title="脚本库"
        search={{ value: search, onChange: setSearch, placeholder: "搜索脚本或参数" }}
        actions={
          <>
            <button className="btn btn-text" type="button" onClick={() => setPromptOpen(true)}><SparkIcon />获取生成提示词</button>
            <button className="btn btn-primary" type="button" onClick={() => setCreating(true)}><PlusIcon />新建脚本</button>
          </>
        }
      />

      <div className="filters">
        <select className="select filter-select" aria-label="按模式筛选" value={modeFilter} onChange={(event) => setModeFilter(event.target.value as ModeFilter)}>
          <option value="all">全部模式</option>
          <option value="http">HTTP</option>
          <option value="browser">浏览器</option>
        </select>
      </div>

      {loading ? <TableSkeleton columns={[3, 1, 2, 2, 1, 3]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={scripts.length === 0 ? "脚本库为空" : "没有匹配的脚本"}
          actionLabel={scripts.length === 0 ? "获取生成提示词" : "清除筛选"}
          onAction={() => (scripts.length === 0 ? setPromptOpen(true) : (setSearch(""), setModeFilter("all")))}
        />
      ) : (
        <div className="script-card-list">
          {visible.map((script) => {
            const fields = scriptFields(script)
            const creds = scriptCredentials(script)
            return (
              <article className="script-card" key={script.id}>
                <div className="script-card-head">
                  <div className="script-card-title">
                    <button className="row-link script-name" type="button" onClick={() => setDetail(script)}>{script.name}</button>
                    <p className="script-summary">{script.summary || "暂无描述"}</p>
                    <div className="script-card-meta">
                      <ModeBadge mode={script.mode} />
                      <span>{script.source ?? (script.builtin ? "内置" : "自定义")}</span>
                      <span className="meta-sep">·</span>
                      <span>{usage(script)} 个任务在用</span>
                    </div>
                  </div>
                  <div className="script-card-actions">
                    <button className="btn btn-text" type="button" onClick={() => setDetail(script)}>详情</button>
                    <button
                      className="btn btn-primary btn-sm"
                      type="button"
                      onClick={() => onOpenWizard({ initialScriptId: script.id, initialStep: 2 })}
                    >
                      用此脚本
                    </button>
                    <RowMenu
                      items={[
                        { label: "编辑脚本", onClick: () => setEditing(script) },
                        { label: "复制为新脚本", onClick: () => setCopying(script) },
                        ...(script.builtin ? [] : [{ label: "删除脚本", onClick: () => setPending(script) }])
                      ]}
                    />
                  </div>
                </div>
                <div className="script-card-fields">
                  <section className="script-field-group">
                    <h3>运行参数</h3>
                    <FieldChips fields={fields} limit={4} />
                  </section>
                  <section className="script-field-group">
                    <h3>需要的凭证</h3>
                    <FieldChips fields={creds} limit={4} />
                  </section>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {promptOpen ? <PromptDialog onClose={() => setPromptOpen(false)} notify={notify} /> : null}
      {creating ? <NewScriptDialog onClose={() => setCreating(false)} onSaved={saved} notify={notify} /> : null}
      {editing ? <NewScriptDialog script={editing} onClose={() => setEditing(null)} onSaved={saved} notify={notify} /> : null}
      {copying ? <NewScriptDialog source={copying} onClose={() => setCopying(null)} onSaved={saved} notify={notify} /> : null}

      {detail ? (
        <Drawer title={detail.name} onClose={() => setDetail(null)} className="drawer--detail" wide>
          <div className="meta meta--grid">
            <div className="meta-row"><span className="meta-key">模式</span><span className="meta-value"><ModeBadge mode={detail.mode} /></span></div>
            <div className="meta-row"><span className="meta-key">来源</span><span className="meta-value">{detail.source ?? (detail.builtin ? "内置" : "自定义")}</span></div>
            <div className="meta-row"><span className="meta-key">使用次数</span><span className="meta-value tabular">{usage(detail)}</span></div>
            <div className="meta-row meta-row--wide"><span className="meta-key">描述</span><span className="meta-value">{detail.description ?? detail.summary ?? "—"}</span></div>
          </div>
          <section className="form-section">
            <h2 className="section-title">运行参数</h2>
            <p className="section-note">新建任务时可以填写的字段；留空时使用脚本默认值。</p>
            <FieldTable fields={scriptFields(detail)} empty="这个脚本没有可填写的参数。" />
          </section>
          <section className="form-section">
            <h2 className="section-title">需要的凭证</h2>
            <p className="section-note">凭证保存在凭证库，不会写进脚本或日志。</p>
            <FieldTable fields={scriptCredentials(detail)} empty="这个脚本不需要凭证。" secret />
          </section>
          <section className="form-section">
            <h2 className="section-title">示例参数</h2>
            <CodeBlock value={JSON.stringify(fieldsDefaults(scriptFields(detail)), null, 2)} />
          </section>
          <section className="form-section">
            <h2 className="section-title">脚本源码</h2>
            <p className="section-note">只读展示，修改脚本请用「编辑脚本」。</p>
            <CodeBlock value={detail.code ?? "—"} />
          </section>
          <div className="drawer-sticky-actions">
            <button className="btn btn-text" type="button" onClick={() => void trial(detail)}><PlayIcon />试运行</button>
            <button className="btn btn-primary" type="button" onClick={() => { setDetail(null); onOpenWizard({ initialScriptId: detail.id, initialStep: 2 }) }}>用此脚本新建任务</button>
          </div>
        </Drawer>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title="删除脚本"
          description={affected(pending).length > 0
            ? "以下任务将受影响：" + affected(pending).map((task) => task.name).join("、") + "。删除后这些任务将无法运行，请确认继续。"
            : "删除后无法恢复，请确认继续。"}
          confirmLabel="删除"
          onConfirm={() => void remove()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </main>
  )
}
