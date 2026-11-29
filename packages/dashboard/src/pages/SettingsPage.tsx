import { useEffect, useState } from "react"
import { api, errorMessage } from "../api"
import { Field } from "../components/Fields"
import { LoadingRows } from "../components/States"
import { PageHeader } from "../components/TopBar"
import type { Notify, NotifyPolicy, SettingsPatch, ThemePreference } from "../types"

export function SettingsPage({
  notify,
  preference,
  onThemeChange
}: {
  notify: Notify
  preference: ThemePreference
  onThemeChange: (value: ThemePreference) => void
}) {
  const [policy, setPolicy] = useState<NotifyPolicy>("always")
  const [channels, setChannels] = useState("")
  const [engineUrl, setEngineUrl] = useState("")
  const [token, setToken] = useState("")
  const [theme, setTheme] = useState<ThemePreference>(preference)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    api.getSettings()
      .then((value) => {
        if (!active) return
        setPolicy(value.notifyPolicy)
        setChannels(value.channels)
        setEngineUrl(value.engineUrl)
        setToken("")
        setTheme(value.theme === preference ? preference : value.theme)
        if (value.theme !== preference) onThemeChange(value.theme)
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const save = async () => {
    setSaving(true)
    setError("")
    const patch: SettingsPatch = {
      notifyPolicy: policy,
      channels,
      engineUrl,
      theme
    }
    if (token) patch.token = token
    try {
      await api.updateSettings(patch)
      setToken("")
      onThemeChange(theme)
      notify("设置已保存")
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <main className="page"><LoadingRows count={5} columns={[2, 3]} /></main>

  return (
    <main className="page">
      <PageHeader title="设置" actions={
        <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void save()}>保存设置</button>
      } />
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <form className="form" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <section className="form-section">
          <h2 className="section-title">通知</h2>
          <div className="form-grid">
            <Field label="通知策略" help="选择每次运行后通知，或仅在失败时通知。">
              <select className="select" value={policy} onChange={(event) => setPolicy(event.target.value as NotifyPolicy)}>
                <option value="always">每次运行后通知</option>
                <option value="failure">仅失败时通知</option>
              </select>
            </Field>
            <Field label="通知渠道" help="填写渠道地址，多个用逗号分隔。">
              <input className="input" value={channels} onChange={(event) => setChannels(event.target.value)} />
            </Field>
          </div>
        </section>
        <section className="form-section">
          <h2 className="section-title">引擎连接</h2>
          <div className="form-grid">
            <Field label="引擎地址">
              <input className="input" value={engineUrl} placeholder="http://127.0.0.1:8787" onChange={(event) => setEngineUrl(event.target.value)} />
            </Field>
            <Field label="令牌" help="明文不会再次显示；留空表示不修改。">
              <input className="input" type="password" autoComplete="off" value={token} placeholder="留空保持不变" onChange={(event) => setToken(event.target.value)} />
            </Field>
          </div>
        </section>
        <section className="form-section">
          <h2 className="section-title">外观</h2>
          <Field label="主题">
            <select className="select" value={theme} onChange={(event) => setTheme(event.target.value as ThemePreference)}>
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </Field>
        </section>
      </form>
    </main>
  )
}
