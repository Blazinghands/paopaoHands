import { getLang, setLang, t } from "../i18n"
import { useState } from "react"
import { api, errorMessage, readToken } from "../api"
import { MonitorIcon, MoonIcon, SunIcon } from "../icons"
import { PageHeader } from "../components/TopBar"
import type { Notify, ThemePreference } from "../types"

function themes(): Array<{ value: ThemePreference; label: string; hint: string; Icon: typeof SunIcon }> {
  return [
    { value: "system", label: t("跟随系统"), hint: t("随设备自动切换"), Icon: MonitorIcon },
    { value: "light", label: t("浅色"), hint: t("始终使用明亮界面"), Icon: SunIcon },
    { value: "dark", label: t("深色"), hint: t("适合夜间查看"), Icon: MoonIcon }
  ]
}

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
      <PageHeader title={t("设置")} />

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t("外观")}</h2>
            <p className="section-note">{t("选择后立即生效，并保存在这台设备上。")}</p>
          </div>
        </div>
        <div className="theme-options" role="group" aria-label={t("主题")}>
          {themes().map(({ value, label, hint, Icon }) => (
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
            <h2 className="section-title">{t("语言")}</h2>
            <p className="section-note">{t("界面文字会立即切换，并保存在这台设备上。")}</p>
          </div>
        </div>
        <div className="segmented" role="group" aria-label={t("语言")}>
          <button
            className={"segmented-item" + (getLang() === "zh" ? " is-active" : "")}
            type="button"
            aria-pressed={getLang() === "zh"}
            onClick={() => setLang("zh")}
          >中文</button>
          <button
            className={"segmented-item" + (getLang() === "en" ? " is-active" : "")}
            type="button"
            aria-pressed={getLang() === "en"}
            onClick={() => setLang("en")}
          >English</button>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t("连接")}</h2>
            <p className="section-note">{t("面板连接到你自己的签到引擎，令牌只保存在当前浏览器。")}</p>
          </div>
        </div>
        <div className="settings-list">
          <div className="settings-row">
            <span className="settings-row-label">{t("面板地址")}</span>
            <code className="settings-row-value">{address}</code>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">{t("访问令牌")}</span>
            <span className={"settings-badge" + (tokenReady ? " settings-badge--on" : " settings-badge--off")}>
              {tokenReady ? t("已配置") : t("未配置")}
            </span>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">{t("修改令牌")}</span>
            <span className="settings-row-value">{t("点击左下角齿轮「连接设置」")}</span>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t("数据")}</h2>
            <p className="section-note">{t("运行记录按保留天数自动清理，也可以在执行统计页手动清理。")}</p>
          </div>
        </div>
        <div className="settings-list">
          <div className="settings-row">
            <span className="settings-row-label">{t("记录位置")}</span>
            <span className="settings-row-value">{t("引擎本地的 SQLite 数据库")}</span>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">{t("登录信息安全")}</span>
            <span className="settings-row-value">{t("加密保存，仅授权后可读取")}</span>
          </div>
        </div>
      </section>
    </main>
  )
}
