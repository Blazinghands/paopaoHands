import { listText, t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { CodeBlock, ConfirmDialog, Drawer } from "../components/Dialog"
import { DetailTabs } from "../components/DetailTabs"
import { ModeBadge, SearchField } from "../components/Fields"
import type { LogSource } from "../components/LogDrawer"
import { PromptDialog } from "../components/PromptDialog"
import { RowMenu } from "../components/RowMenu"
import { NewScriptDialog } from "../components/ScriptDialogs"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import type { WizardRequest } from "../components/TaskWizard"
import { PageHeader } from "../components/TopBar"
import { LinkIcon, MonitorIcon, PlayIcon, PlusIcon, RefreshIcon, SparkIcon, TrashIcon } from "../icons"
import type { FieldDescriptor, Notify, ScriptDescriptor, Task } from "../types"
import { fieldsDefaults, scriptCredentials, scriptFields } from "../utils"

type ModeFilter = "all" | "http" | "browser"
type ScriptTab = "overview" | "fields" | "code"

function fieldHint(field: FieldDescriptor): string {
  return field.help || field.placeholder || "—"
}

function FieldTable({ fields, empty, secret = false }: { fields: FieldDescriptor[]; empty: string; secret?: boolean }) {
  if (fields.length === 0) return <p className="cell-muted">{empty}</p>
  return (
    <div className="table-wrap field-table-wrap">
      <table className="field-table">
        <thead>
          <tr>
            <th scope="col">{t("字段")}</th>
            <th scope="col">{t("名称")}</th>
            <th scope="col">{t("必填")}</th>
            <th scope="col">{t("说明")}</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field.key}>
              <td><code className="field-code">{field.key}</code></td>
              <td>{field.label || "—"}</td>
              <td><span className={"field-required" + (field.required ? " is-required" : "")}>{field.required ? t("必填") : t("可选")}</span></td>
              <td className="cell-muted">{secret ? (field.help || t("加密保存，不会显示")) : fieldHint(field)}</td>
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
  const [hidden, setHidden] = useState<ScriptDescriptor[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all")
  const [detail, setDetail] = useState<ScriptDescriptor | null>(null)
  const [detailTab, setDetailTab] = useState<ScriptTab>("overview")
  const [editing, setEditing] = useState<ScriptDescriptor | null>(null)
  const [copying, setCopying] = useState<ScriptDescriptor | null>(null)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<ScriptDescriptor | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [busyId, setBusyId] = useState("")

  useEffect(() => { setDetailTab("overview") }, [detail?.id])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([api.listScripts(), api.tasks(), api.hiddenScripts()])
      .then(([scriptList, taskList, hiddenList]) => {
        if (!active) return
        setScripts(scriptList)
        setTasks(taskList)
        setHidden(hiddenList)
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
      notify(t("脚本已删除"))
      setPending(null)
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
      setPending(null)
    } finally {
      setBusyId("")
    }
  }

  const restoreHidden = async () => {
    try {
      const count = await api.restoreHiddenScripts()
      notify(t("已恢复 {count} 个内置脚本", { count }))
      onRefresh()
    } catch (cause) {
      notify(errorMessage(cause))
    }
  }

  const trial = async (script: ScriptDescriptor) => {
    const fields = scriptFields(script)
    const missing = fields.filter((field) => field.required && String(fieldsDefaults(fields)[field.key] ?? "").trim() === "")
    if (missing.length > 0) {
      notify(t("该脚本有必填参数，请先在任务向导中填写"))
      setDetail(null)
      onOpenWizard({ initialScriptId: script.id, initialStep: 2 })
      return
    }
    try {
      const result = await api.trialScript(script.id, { params: fieldsDefaults(fields) })
      onOpenLog({ trial: result, title: t("{name} 试运行", { name: script.name }) })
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
        title={t("脚本库")}
        subtitle={scripts.length > 0 ? t("{count} 个脚本 · 先按场景生成，再按需微调", { count: scripts.length }) : t("先按场景生成脚本，不需要自己写代码")}
        search={{ value: search, onChange: setSearch, placeholder: t("搜索脚本或参数") }}
        actions={
          <>
            <button className="btn btn-secondary" type="button" onClick={() => setCreating(true)}><PlusIcon />{t("手写脚本")}</button>
            <button className="btn btn-primary" type="button" onClick={() => setPromptOpen(true)}><SparkIcon />{t("按场景生成脚本")}</button>
          </>
        }
      />

      <div className="filters">
        <select className="select filter-select" aria-label={t("按模式筛选")} value={modeFilter} onChange={(event) => setModeFilter(event.target.value as ModeFilter)}>
          <option value="all">{t("全部模式")}</option>
          <option value="http">HTTP</option>
          <option value="browser">{t("浏览器")}</option>
        </select>
        {hidden.length > 0 ? (
          <button className="btn btn-text btn-sm" type="button" onClick={() => void restoreHidden()}>
            <RefreshIcon />{t("恢复 {count} 个已隐藏的内置脚本", { count: hidden.length })}
          </button>
        ) : null}
      </div>

      {loading ? <TableSkeleton columns={[3, 1, 2, 2, 1, 3]} rows={5} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={scripts.length === 0 ? t("脚本库为空") : t("没有匹配的脚本")}
          actionLabel={scripts.length === 0 ? t("获取生成提示词") : t("清除筛选")}
          onAction={() => (scripts.length === 0 ? setPromptOpen(true) : (setSearch(""), setModeFilter("all")))}
        />
      ) : (
        <div className="script-list" role="list">
          {visible.map((script) => {
            const fields = scriptFields(script)
            const creds = scriptCredentials(script)
            return (
              <article className={"script-row script-row--" + script.mode} key={script.id} role="listitem">
                <span className="script-row-icon" aria-hidden="true">
                  {script.mode === "browser" ? <MonitorIcon /> : <LinkIcon />}
                </span>
                <div className="script-row-main">
                  <div className="script-row-head">
                    <button className="row-link script-row-name" type="button" onClick={() => setDetail(script)}>{script.name}</button>
                    <ModeBadge mode={script.mode} />
                    <span className="script-row-source">{script.source ?? (script.builtin ? t("内置") : t("自定义"))}</span>
                  </div>
                  <p className="script-row-summary">{script.summary || t("暂无描述")}</p>
                  <div className="script-row-meta">
                    <span>{fields.length > 0 ? t("{count} 个运行参数", { count: fields.length }) : t("无需参数")}</span>
                    {creds.length > 0 ? (
                      <>
                        <span className="script-row-sep" aria-hidden="true">·</span>
                        <span className="script-row-meta-key">{t("需要 {count} 项登录信息", { count: creds.length })}</span>
                      </>
                    ) : null}
                    <span className="script-row-sep" aria-hidden="true">·</span>
                    <span className={usage(script) > 0 ? "script-row-meta-usage" : undefined}>{t("{count} 个任务在用", { count: usage(script) })}</span>
                  </div>
                </div>
                <div className="script-row-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => onOpenWizard({ initialScriptId: script.id, initialStep: 2 })}
                  >
                    {t("用此脚本")}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={() => setDetail(script)}>{t("详情")}</button>
                  <RowMenu
                    items={script.builtin
                      ? [{ label: t("删除脚本"), onClick: () => setPending(script) }]
                      : [
                          { label: t("编辑脚本"), onClick: () => setEditing(script) },
                          { label: t("复制为新脚本"), onClick: () => setCopying(script) },
                          { label: t("删除脚本"), onClick: () => setPending(script) }
                        ]
                    }
                  />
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
          <DetailTabs
            tabs={[
              { id: "overview", label: t("概览") },
              { id: "fields", label: t("参数与凭证") },
              { id: "code", label: t("脚本源码") }
            ]}
            value={detailTab}
            onChange={setDetailTab}
            label={t("脚本详情")}
          />

          {detailTab === "overview" ? (
            <div className="detail-summary">
              <p className="detail-summary-text">{detail.description ?? detail.summary ?? t("这个脚本还没有描述。")}</p>
              <div className="detail-summary-grid">
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("模式")}</span>
                  <span className="detail-summary-value"><ModeBadge mode={detail.mode} /></span>
                </div>
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("来源")}</span>
                  <span className="detail-summary-value">{detail.source ?? (detail.builtin ? t("内置") : t("自定义"))}</span>
                </div>
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("运行参数")}</span>
                  <span className="detail-summary-value tabular">{scriptFields(detail).length}</span>
                </div>
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("登录字段")}</span>
                  <span className="detail-summary-value tabular">{scriptCredentials(detail).length}</span>
                </div>
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("使用次数")}</span>
                  <span className="detail-summary-value tabular">{usage(detail)}</span>
                </div>
                <div className="detail-summary-cell">
                  <span className="detail-summary-key">{t("脚本编号")}</span>
                  <span className="detail-summary-value mono">{detail.id}</span>
                </div>
              </div>
            </div>
          ) : detailTab === "fields" ? (
            <>
              <section className="form-section">
                <h2 className="section-title">{t("运行参数")}</h2>
                <p className="section-note">{t("新建任务时可以填写的字段；留空时使用脚本默认值。")}</p>
                <FieldTable fields={scriptFields(detail)} empty={t("这个脚本没有可填写的参数。")} />
              </section>
              <section className="form-section">
                <h2 className="section-title">{t("需要的登录信息")}</h2>
                <p className="section-note">{t("登录信息会加密保存，不会写进脚本或日志。")}</p>
                <FieldTable fields={scriptCredentials(detail)} empty={t("这个脚本不需要登录信息。")} secret />
              </section>
              <section className="form-section">
                <h2 className="section-title">{t("示例参数")}</h2>
                <CodeBlock value={JSON.stringify(fieldsDefaults(scriptFields(detail)), null, 2)} />
              </section>
            </>
          ) : (
            <section className="form-section">
              <h2 className="section-title">{t("脚本源码")}</h2>
              <p className="section-note">{t("只读展示，修改脚本请用「编辑脚本」。")}</p>
              <CodeBlock value={detail.code ?? "—"} />
            </section>
          )}

          <div className="drawer-sticky-actions">
            <button className="btn btn-danger-soft" type="button" onClick={() => { setDetail(null); setPending(detail) }}><TrashIcon />{t("删除脚本")}</button>
            <button className="btn btn-aurora btn-run-quiet" type="button" onClick={() => void trial(detail)}><PlayIcon />{t("试运行")}</button>
            <button className="btn btn-primary" type="button" onClick={() => { setDetail(null); onOpenWizard({ initialScriptId: detail.id, initialStep: 2 }) }}>{t("用此脚本新建任务")}</button>
          </div>
        </Drawer>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={t("删除脚本")}
          description={pending.builtin
            ? t("这是内置脚本。删除后会从脚本库隐藏，已有任务不受影响，之后可一键恢复。")
            : affected(pending).length > 0
              ? t("以下任务将受影响：{tasks}。删除后这些任务将无法运行，请确认继续。", { tasks: listText(affected(pending).map((task) => task.name)) })
              : t("删除后无法恢复，请确认继续。")}
          confirmLabel={t("删除")}
          onConfirm={() => void remove()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </main>
  )
}
