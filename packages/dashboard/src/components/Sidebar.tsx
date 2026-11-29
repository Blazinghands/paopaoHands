import { useState } from "react"
import {
  BrandMarkIcon,
  ChartIcon,
  ChevronDownIcon,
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

/** 常用功能直接放在前面，专业设置收进“更多”。 */
const NAV: NavEntry[] = [
  { name: "overview", label: "首页", view: { name: "overview" }, Icon: HomeIcon },
  { name: "tasks", label: "自动任务", view: { name: "tasks" }, Icon: ListIcon },
  { name: "runs", label: "执行记录", view: { name: "runs" }, Icon: HistoryIcon },
  { name: "stats", label: "成绩单", view: { name: "stats" }, Icon: ChartIcon },
  { name: "settings", label: "设置", view: { name: "settings" }, Icon: SettingsIcon }
]

const MORE_NAV: NavEntry[] = [
  { name: "scripts", label: "脚本库", view: { name: "scripts" }, Icon: CodeIcon },
  { name: "secrets", label: "凭证库", view: { name: "secrets" }, Icon: KeyIcon }
]

const THEME_NEXT: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system"
}

const THEME_LABEL: Record<ThemePreference, string> = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色"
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
  const [moreOpen, setMoreOpen] = useState(false)
  const advancedActive = active === "scripts" || active === "secrets"
  const showMore = moreOpen || advancedActive

  const go = (view: View) => {
    setMenuOpen(false)
    navigate(view)
  }

  const renderEntry = (entry: NavEntry, advanced = false) => {
    const { name, label, view, Icon } = entry
    return (
      <button
        className={"nav-item" + (advanced ? " nav-sub" : "")}
        type="button"
        key={name}
        title={label}
        data-label={label}
        aria-current={isActive(name, active) ? "page" : undefined}
        onClick={() => go(view)}
      >
        <Icon />
        <span>{label}</span>
      </button>
    )
  }

  const moreToggle = (
    <button
      className="nav-item nav-more"
      type="button"
      title="更多"
      data-label="更多"
      aria-expanded={showMore}
      onClick={() => setMoreOpen((current) => !current)}
    >
      <ChevronDownIcon />
      <span>更多</span>
    </button>
  )

  const moreEntries = showMore ? MORE_NAV.map((entry) => renderEntry(entry, true)) : null

  const themeButton = (
    <button
      className="btn btn-icon"
      type="button"
      aria-label={"主题：" + THEME_LABEL[preference]}
      title={"主题：" + THEME_LABEL[preference]}
      onClick={() => onThemeChange(THEME_NEXT[preference])}
    >
      <ThemeIcon preference={preference} />
    </button>
  )

  const connectionButton = (
    <button
      className="btn btn-icon"
      type="button"
      aria-label="连接设置"
      title="连接设置"
      onClick={() => { setMenuOpen(false); onOpenConnection() }}
    >
      <SettingsIcon />
    </button>
  )

  const statusText = connected ? "已连接" : "未连接"

  return (
    <>
      <aside className="sidebar" aria-label="主导航">
        <button className="brand" type="button" data-label="泡泡之手" onClick={() => go({ name: "overview" })}>
          <span className="brand-mark"><BrandMarkIcon /></span>
          <span className="brand-name">泡泡之手</span>
        </button>
        <nav className="sidebar-nav" aria-label="页面">
          {NAV.map((entry) => renderEntry(entry))}
          {moreToggle}
          {moreEntries}
        </nav>
        <div className="sidebar-foot">
          <div className={"conn " + (connected ? "conn--on" : "conn--off")} role="status">
            <span className="conn-dot" aria-hidden="true" />
            <span>{statusText}</span>
          </div>
          <div className="foot-actions">
            {themeButton}
            {connectionButton}
          </div>
        </div>
      </aside>

      <div className="mobile-bar">
        <button className="mobile-brand" type="button" data-label="泡泡之手" onClick={() => go({ name: "overview" })}>
          <span className="brand-mark"><BrandMarkIcon /></span>
          <span>泡泡之手</span>
        </button>
        <button
          className="btn btn-icon"
          type="button"
          aria-label="导航菜单"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((current) => !current)}
        >
          <MenuIcon />
        </button>
        {menuOpen ? (
          <div className="mobile-menu">
            {NAV.map((entry) => renderEntry(entry))}
            {moreToggle}
            {moreEntries}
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
