import { useState } from "react"
import { api, errorMessage, readToken } from "../api"
import { MonitorIcon, MoonIcon, SunIcon } from "../icons"
import { PageHeader } from "../components/TopBar"
import type { Notify, ThemePreference } from "../types"

const THEMES: Array<{ value: ThemePreference; label: string; hint: string; Icon: typeof SunIcon }> = [
  { value: "system", label: "跟随系统", hint: "随设备自动切换", Icon: MonitorIcon },
  { value: "light", label: "浅色", hint: "始终使用明亮界面", Icon: SunIcon },
  { value: "dark", label: "深色", hint: "适合夜间查看", Icon: MoonIcon }
]

export function SettingsPage({
  notify,
  preference,
  onThemeChange
}: {
  notify: Notify
  preference: ThemePreference
  onThemeChange: (value: ThemePreference) => void
}) {
  const [theme, setTheme] = useState<ThemePreference>(preference)
  const [saving, setSaving] = useState<ThemePreference | "">("")
  const tokenReady = Boolean(readToken())
  const address = window.location.origin + (import.meta.env.BASE_URL.replace(/\/$/, "") || "")

  const chooseTheme = async (value: ThemePreference) => {
    setTheme(value)
    onThemeChange(value)
    setSaving(value)
    try {
      // 服务端存 auto 表示跟随系统；本地偏好已即时生效。
      await api.updateSettings({ theme: value })
    } catch (cause) {
      notify(errorMessage(cause))
    } finally {
      setSaving("")
    }
  }

  return (
    <main className="page">
      <PageHeader title="设置" />

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">外观</h2>
            <p className="section-note">选择后立即生效，并保存在这台设备上。</p>
          </div>
        </div>
        <div className="theme-options" role="group" aria-label="主题">
          {THEMES.map(({ value, label, hint, Icon }) => (
            <button
              key={value}
              className={"theme-option" + (theme === value ? " is-active" : "")}
              type="button"
              aria-pressed={theme === value}
              disabled={saving === value}
              onClick={() => void chooseTheme(value)}
            >
              <span className="theme-option-icon"><Icon /></span>
              <span className="theme-option-copy">
                <strong>{label}</strong>
                <span>{hint}</span>
              </span>
              <span className="theme-option-check" aria-hidden="true">{theme === value ? "✓" : ""}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">连接</h2>
            <p className="section-note">面板连接到你自己的签到引擎，令牌只保存在当前浏览器。</p>
          </div>
        </div>
        <div className="settings-list">
          <div className="settings-row">
            <span className="settings-row-label">面板地址</span>
            <code className="settings-row-value">{address}</code>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">访问令牌</span>
            <span className={"settings-badge" + (tokenReady ? " settings-badge--on" : " settings-badge--off")}>
              {tokenReady ? "已配置" : "未配置"}
            </span>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">修改令牌</span>
            <span className="settings-row-value">点击左下角齿轮「连接设置」</span>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">数据</h2>
            <p className="section-note">运行记录按保留天数自动清理，也可以在执行统计页手动清理。</p>
          </div>
        </div>
        <div className="settings-list">
          <div className="settings-row">
            <span className="settings-row-label">记录位置</span>
            <span className="settings-row-value">引擎本地的 SQLite 数据库</span>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">登录信息安全</span>
            <span className="settings-row-value">加密保存，仅授权后可读取</span>
          </div>
        </div>
      </section>
    </main>
  )
}
