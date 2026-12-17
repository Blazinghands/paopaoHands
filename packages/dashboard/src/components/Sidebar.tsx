import { getLang, setLang, t } from "../i18n"
import { useState } from "react"
import {
  BrandMarkIcon,
  ChartIcon,
  CodeIcon,
  HistoryIcon,
  HomeIcon,
  KeyIcon,
  ListIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon
} from "../icons"
import type { Navigate, ThemePreference, View } from "../types"

type NavEntry = { name: View["name"]; label: string; view: View; Icon: typeof HomeIcon }

function navEntries(): NavEntry[] {
  return [
    { name: "overview", label: t("首页"), view: { name: "overview" }, Icon: HomeIcon },
    { name: "tasks", label: t("自动任务"), view: { name: "tasks" }, Icon: ListIcon },
    { name: "runs", label: t("执行记录"), view: { name: "runs" }, Icon: HistoryIcon },
    { name: "stats", label: t("执行统计"), view: { name: "stats" }, Icon: ChartIcon },
    { name: "scripts", label: t("脚本库"), view: { name: "scripts" }, Icon: CodeIcon },
    { name: "secrets", label: t("登录信息"), view: { name: "secrets" }, Icon: KeyIcon },
    { name: "settings", label: t("设置"), view: { name: "settings" }, Icon: SettingsIcon }
  ]
}

const THEME_NEXT: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system"
}

function themeLabel(preference: ThemePreference): string {
  return preference === "system" ? t("跟随系统") : preference === "light" ? t("浅色") : t("深色")
}

function ThemeIcon({ preference }: { preference: ThemePreference }) {
  if (preference === "system") return <MonitorIcon />
  if (preference === "light") return <SunIcon />
  return <MoonIcon />
}

function isActive(name: View["name"], active: View["name"]): boolean {
  return name === active
}

export function Sidebar({
  active,
  navigate,
  preference,
  onThemeChange,
  onOpenConnection,
  connected
}: {
  active: View["name"]
  navigate: Navigate
  preference: ThemePreference
  onThemeChange: (preference: ThemePreference) => void
  onOpenConnection: () => void
  connected: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  const go = (view: View) => {
    setMenuOpen(false)
    navigate(view)
  }

  const renderEntry = (entry: NavEntry) => {
    const { name, label, view, Icon } = entry
    return (
      <button
        className="nav-item"
        type="button"
        key={name}
        title={label}
        data-label={label}
        data-view={name}
        aria-current={isActive(name, active) ? "page" : undefined}
        onClick={() => go(view)}
      >
        <Icon />
        <span>{label}</span>
      </button>
    )
  }

  const themeButton = (
    <button
      className="btn btn-icon"
      type="button"
      aria-label={t("主题：{label}", { label: themeLabel(preference) })}
      title={t("主题：{label}", { label: themeLabel(preference) })}
      onClick={() => onThemeChange(THEME_NEXT[preference])}
    >
      <ThemeIcon preference={preference} />
    </button>
  )

  const lang = getLang()
  const languageButton = (
    <button
      className="btn btn-icon btn-lang"
      type="button"
      aria-label={lang === "en" ? t("切换到中文") : t("切换到英文")}
      title={lang === "en" ? t("切换到中文") : t("切换到英文")}
      onClick={() => setLang(lang === "en" ? "zh" : "en")}
    >
      {lang === "en" ? "EN" : "中"}
    </button>
  )

  const connectionButton = (
    <button
      className="btn btn-icon"
      type="button"
      aria-label={t("连接设置")}
      title={t("连接设置")}
      onClick={() => { setMenuOpen(false); onOpenConnection() }}
    >
      <SettingsIcon />
    </button>
  )

  const statusText = connected ? t("已连接") : t("未连接")

  return (
    <>
      <aside className="sidebar" aria-label={t("主导航")}>
        <button className="brand" type="button" data-label={t("泡泡之手")} onClick={() => go({ name: "overview" })}>
          <span className="brand-mark"><BrandMarkIcon /></span>
          <span className="brand-name">{t("泡泡之手")}</span>
        </button>
        <nav className="sidebar-nav" aria-label={t("页面")}>
          {navEntries().map((entry) => renderEntry(entry))}
        </nav>
        <div className="sidebar-foot">
          <div className={"conn " + (connected ? "conn--on" : "conn--off")} role="status">
            <span className="conn-dot" aria-hidden="true" />
            <span>{statusText}</span>
          </div>
          <div className="foot-actions">
            {languageButton}
            {themeButton}
            {connectionButton}
          </div>
        </div>
      </aside>

      <div className="mobile-bar">
        <button className="mobile-brand" type="button" data-label={t("泡泡之手")} onClick={() => go({ name: "overview" })}>
          <span className="brand-mark"><BrandMarkIcon /></span>
          <span>{t("泡泡之手")}</span>
        </button>
        <button
          className="btn btn-icon"
          type="button"
          aria-label={t("导航菜单")}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((current) => !current)}
        >
          <MenuIcon />
        </button>
        {menuOpen ? (
          <div className="mobile-menu">
            {navEntries().map((entry) => renderEntry(entry))}
            <div className={"conn " + (connected ? "conn--on" : "conn--off")} role="status">
              <span className="conn-dot" aria-hidden="true" />
              <span>{statusText}</span>
            </div>
            <div className="foot-actions">
              {themeButton}
              {connectionButton}
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}
