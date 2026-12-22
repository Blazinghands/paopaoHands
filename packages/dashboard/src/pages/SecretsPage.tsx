import { listText, t } from "../i18n"
import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { ConfirmDialog, Drawer } from "../components/Dialog"
import { DetailTabs } from "../components/DetailTabs"
import { LoginRecoveryActions } from "../components/LoginRecovery"
import { SecretForm } from "../components/SecretForm"
import { EmptyState, ErrorState, TableSkeleton } from "../components/States"
import { PageHeader } from "../components/TopBar"
import { CalendarIcon, ClockIcon, CopyIcon, EyeIcon, EyeOffIcon, KeyIcon, LinkIcon, PencilIcon, PlusIcon, RefreshIcon, TrashIcon } from "../icons"
import { describeSecretKey, maskSecretValue } from "../secretFields"
import type { Navigate, Notify, SecretMeta, Task } from "../types"
import { credentialExpiryInfo, formatTime, taskSiteUrl } from "../utils"

type ExpiryInfo = ReturnType<typeof credentialExpiryInfo>
const SECRET_TONES = ["green", "amber", "teal", "coral", "violet", "rose"] as const

function secretTone(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return SECRET_TONES[hash % SECRET_TONES.length] ?? "green"
}

function expiryHeadline(expiry: ExpiryInfo): string {
  if (expiry.state === "unknown") return t("未识别到过期时间")
  if (expiry.state === "expired") return t("凭证已于 {time} 过期", { time: expiry.expiresAtText })
  return t("凭证到期：{time}", { time: expiry.expiresAtText })
}

function expiryBadge(expiry: ExpiryInfo): string {
  if (expiry.state === "unknown") return t("未识别")
  if (expiry.state === "expired") return t("已过期")
  if (expiry.state === "soon") return t("只剩 {days} 天", { days: expiry.daysLeft ?? 0 })
  return t("还有 {days} 天", { days: expiry.daysLeft ?? 0 })
}

function nextLoginLine(expiry: ExpiryInfo): string {
  if (expiry.state === "unknown") return t("无法预估下次手动登录时间")
  if (expiry.state === "expired") return t("预计现在就需要重新登录")
  if (expiry.state === "soon") return t("建议现在重新登录")
  return t("预计下次手动登录：{time} 前后", { time: formatTime(expiry.nextLoginAt?.toISOString()) })
}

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
  const [detailTab, setDetailTab] = useState<"fields" | "tasks">("fields")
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
      notify(t("已复制到剪贴板"))
    } catch {
      notify(t("复制失败，请手动选择文本"))
    }
  }

  const openDetail = async (secret: SecretMeta) => {
    setDetail(secret)
    setDetailTab("fields")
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

  const expiringCount = secrets.filter((secret) => {
    const state = credentialExpiryInfo(secret.expiresAt).state
    return state === "expired" || state === "soon"
  }).length
  const usedCount = secrets.filter((secret) => referenced(secret).length > 0).length
  const unknownCount = secrets.filter((secret) => credentialExpiryInfo(secret.expiresAt).state === "unknown").length

  const remove = async () => {
    if (!pending) return
    setBusyId(pending.id)
    try {
      await api.deleteSecret(pending.id)
      notify(t("登录信息已删除"))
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
        title={t("登录信息")}
        subtitle={secrets.length > 0 ? t("{count} 组登录信息 · 加密保存，运行时自动带入", { count: secrets.length }) : t("保存站点的登录信息")}
        search={{ value: search, onChange: setSearch, placeholder: t("搜索名称或字段") }}
        actions={<button className="btn btn-primary" type="button" onClick={() => setEditing("new")}><PlusIcon />{t("添加登录信息")}</button>}
      />

      <div className="guide-strip">
        <strong>{t("这里保存什么？")}</strong>
        <span>{t("网站要求的 Cookie、账号密码或访问令牌。新建任务时直接填写也会自动存到这里，之后可以重复使用；内容加密保存，不会写进运行日志。")}</span>
      </div>

      {loading && secrets.length === 0 ? <TableSkeleton columns={[2, 2, 2]} rows={4} /> : error ? (
        <ErrorState text={error} onRetry={onRefresh} />
      ) : secrets.length === 0 ? (
        <EmptyState text={t("还没有保存登录信息")} actionLabel={t("添加登录信息")} onAction={() => setEditing("new")} />
      ) : visible.length === 0 ? (
        <EmptyState text={t("没有匹配的登录信息")} actionLabel={t("清除搜索")} onAction={() => setSearch("")} />
      ) : (
        <>
          <section className="secret-summary" aria-label={t("登录信息概览")}>
            <span className="secret-summary-item secret-summary-item--green">
              <KeyIcon />
              <span>{t("登录信息总数")}</span>
              <strong>{secrets.length}</strong>
            </span>
            <span className="secret-summary-item secret-summary-item--teal">
              <LinkIcon />
              <span>{t("正在被任务使用")}</span>
              <strong>{usedCount}</strong>
            </span>
            <span className={"secret-summary-item secret-summary-item--amber" + (expiringCount > 0 ? " is-attention" : "")}>
              <ClockIcon />
              <span>{t("需要关注")}</span>
              <strong>{expiringCount}</strong>
            </span>
            <span className="secret-summary-item secret-summary-item--violet">
              <CalendarIcon />
              <span>{t("未识别过期")}</span>
              <strong>{unknownCount}</strong>
            </span>
          </section>

          <div className="secret-list" role="list">
            {visible.map((secret) => {
              const used = referenced(secret)
              const expiry = credentialExpiryInfo(secret.expiresAt)
              const tone = secretTone(secret.id)
              return (
                <article className={"secret-row tone-" + tone} key={secret.id} role="listitem">
                  <span className="secret-row-icon" aria-hidden="true"><KeyIcon /></span>
                  <div className="secret-row-main">
                    <div className="secret-row-head">
                      <button className="row-link secret-row-name" type="button" onClick={() => void openDetail(secret)}>{secret.name}</button>
                      <span className={"cred-state-pill is-" + expiry.state}>{expiryBadge(expiry)}</span>
                      <span className="secret-row-updated">{t("更新于 {time}", { time: formatTime(secret.updatedAt) })}</span>
                    </div>
                    <div className="secret-row-fields">
                      {secret.keys.length === 0 ? (
                        <span className="secret-field-chip is-empty">{t("还没有字段")}</span>
                      ) : (
                        secret.keys.map((key) => (
                          <span className="secret-field-chip" key={key} title={key}>{describeSecretKey(key)}</span>
                        ))
                      )}
                    </div>
                    <div className={"secret-row-expiry is-" + expiry.state}>
                      <span className="secret-row-expiry-icon" aria-hidden="true"><ClockIcon /></span>
                      <strong>{expiryHeadline(expiry)}</strong>
                      <span className="secret-row-expiry-sep" aria-hidden="true">·</span>
                      <span className="secret-row-expiry-next">{nextLoginLine(expiry)}</span>
                    </div>
                  </div>
                  <div className="secret-row-side">
                    <span className={"secret-usage" + (used.length > 0 ? " is-used" : "")}>
                      <span className="secret-usage-dot" aria-hidden="true" />
                      {used.length > 0 ? t("{count} 个任务在用", { count: used.length }) : t("未被任务引用")}
                    </span>
                    <div className="secret-row-actions">
                      {used[0] ? (
                        <LoginRecoveryActions
                          variant="extend"
                          triggerClassName="btn btn-sm secret-open-btn secret-extend-btn"
                          taskId={used[0].id}
                          taskName={used[0].name}
                          targetUrl={taskSiteUrl(used[0])}
                          notify={notify}
                          onRecovered={onRefresh}
                        />
                      ) : (
                        <button
                          className="btn btn-sm secret-open-btn secret-extend-btn"
                          type="button"
                          disabled
                          title={t("需要先让任务使用这个登录信息，才能通过内置浏览器打开目标网站登录页。")}
                        >
                          <RefreshIcon />{t("手动延长登录")}
                        </button>
                      )}
                      <button className="btn btn-sm secret-open-btn" type="button" onClick={() => void openDetail(secret)}>{t("查看详情")}</button>
                      <button className="btn btn-icon" type="button" aria-label={t("编辑登录信息")} title={t("编辑登录信息")} onClick={() => setEditing(secret.id)}><PencilIcon /></button>
                      <button className="btn btn-icon" type="button" aria-label={t("删除登录信息")} title={t("删除登录信息")} disabled={busyId === secret.id} onClick={() => setPending(secret)}><TrashIcon /></button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {detail ? (() => {
        const expiry = credentialExpiryInfo(detail.expiresAt)
        return (
        <Drawer title={detail.name} className="drawer--secret" wide onClose={() => setDetail(null)}>
          <div className={"secret-detail-hero tone-" + secretTone(detail.id)}>
            <div className="secret-detail-top">
              <span className="secret-detail-icon" aria-hidden="true"><KeyIcon /></span>
              <div className="secret-detail-title">
                <strong>{t("{count} 个字段", { count: detail.keys.length })} · {referenced(detail).length > 0 ? t("{count} 个任务在用", { count: referenced(detail).length }) : t("未被任务引用")}</strong>
                <span>{t("更新于 {time}", { time: formatTime(detail.updatedAt) })}</span>
              </div>
              <span className={"cred-state-pill is-" + expiry.state}>{expiryBadge(expiry)}</span>
            </div>
            <div className={"secret-detail-expiry is-" + expiry.state}>
              <div className="secret-detail-expiry-row">
                <span className="secret-detail-expiry-key">{t("凭证过期时间")}</span>
                <strong>{expiryHeadline(expiry)}</strong>
              </div>
              <div className="secret-detail-expiry-row">
                <span className="secret-detail-expiry-key">{t("预计下次手动登录")}</span>
                <span>{nextLoginLine(expiry)}</span>
              </div>
              {detail.expiresFrom ? <div className="secret-detail-expiry-note">{t("来自字段 {field}", { field: detail.expiresFrom })}</div> : null}
            </div>
          </div>

          <DetailTabs
            tabs={[
              { id: "fields", label: t("字段与值") },
              { id: "tasks", label: t("使用任务") }
            ]}
            value={detailTab}
            onChange={setDetailTab}
            label={t("登录信息详情")}
          />

          {detailTab === "fields" ? (
            <section className="form-section">
              <h2 className="section-title">{t("字段与值")}</h2>
              <p className="section-note">{t("点某一行的眼睛只显示这一项；值来自加密登录信息，可随时查看或复制。")}</p>
              {detailLoading ? (
                <p className="field-help">{t("正在读取登录信息…")}</p>
              ) : detail.keys.length === 0 ? (
                <p className="cell-muted">{t("还没有字段，点「编辑登录信息」添加。")}</p>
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
                          {shown ? (value || t("（空）")) : maskSecretValue(value)}
                        </div>
                        <div className="secret-value-actions">
                          <button
                            className="btn btn-icon"
                            type="button"
                            aria-label={shown ? t("隐藏 {field}", { field: describeSecretKey(key) }) : t("显示 {field}", { field: describeSecretKey(key) })}
                            title={shown ? t("隐藏这一项") : t("显示这一项")}
                            onClick={() => toggleReveal(detail, key)}
                          >
                            {shown ? <EyeOffIcon /> : <EyeIcon />}
                          </button>
                          <button
                            className="btn btn-icon"
                            type="button"
                            aria-label={t("复制 {field}", { field: describeSecretKey(key) })}
                            title={t("复制")}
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
          ) : (
            <section className="form-section">
              <h2 className="section-title">{t("被哪些任务使用")}</h2>
              <p className="section-note">{t("同一个登录信息可以被多个任务共用；点击任务名可以前往任务列表。")}</p>
              {referenced(detail).length === 0 ? (
                <p className="field-help">{t("还没有任务使用这个登录信息。")}</p>
              ) : (
                <div className="chip-row">
                  {referenced(detail).map((task) => (
                    <button className="chip chip-link" type="button" key={task.id} onClick={() => navigate({ name: "tasks" })}>{task.name}</button>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="drawer-sticky-actions">
            <button className="btn btn-text" type="button" onClick={() => setDetail(null)}>{t("关闭")}</button>
            <button className="btn btn-primary" type="button" onClick={() => { setDetail(null); setEditing(detail.id) }}><PencilIcon />{t("编辑登录信息")}</button>
          </div>
        </Drawer>
        )
      })() : null}

      {editing !== null ? (
        <Drawer title={editing === "new" ? t("添加登录信息") : t("编辑登录信息")} className="drawer--secret" wide onClose={closeEditor}>
          <SecretForm id={editing === "new" ? undefined : editing} tasks={tasks} notify={notify} onDone={closeEditor} onCancel={closeEditor} />
        </Drawer>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={t("删除登录信息")}
          description={referenced(pending).length > 0
            ? t("以下任务使用该登录信息：{tasks}。删除后这些任务将无法读取登录信息，请确认继续。", { tasks: listText(referenced(pending).map((task) => task.name)) })
            : t("删除后无法恢复，请确认继续。")}
          confirmLabel={t("删除")}
          onConfirm={() => void remove()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </main>
  )
}
