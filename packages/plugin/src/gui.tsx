import type { BrowserWindow } from "electron"
import { Schema } from "effect"
import { Show } from "solid-js"
import {
  Command,
  Ipc,
  MenuItem,
  Panel,
  Plugin,
  Style,
  TitlebarItem,
  type PanelTab,
  type SetupContext,
} from "@opencode/plugin/gui"

type GuiContext = SetupContext<Plugin.Declarations<{}, {}>>
type Options = Record<string, unknown>

const DEFAULT_SERVER_URL = "http://127.0.0.1:8787"
const PANEL_ID = "main"

export const DashboardEmbed = Ipc.define({
  id: "auto-checkin.embed",
  state: Schema.String,
  methods: {},
})

function toOptions(value: unknown): Options {
  return typeof value === "object" && value !== null ? (value as Options) : {}
}

function optionString(values: Options, key: string): string | null {
  const value = values[key]
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

function dashboardUrl(options: unknown): string {
  const values = toOptions(options)
  const base = (optionString(values, "serverUrl") ?? DEFAULT_SERVER_URL).replace(/\/+$/, "")
  const token = optionString(values, "token")
  return token === null ? base + "/" : base + "/?token=" + encodeURIComponent(token)
}

const styles = `
.oac-checkin-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  padding: 8px;
  box-sizing: border-box;
}
.oac-checkin-toolbar {
  display: flex;
  flex: 0 0 auto;
  justify-content: flex-end;
  gap: 8px;
}
.oac-checkin-embed {
  flex: 1 1 auto;
  min-height: 0;
  border-radius: 8px;
  overflow: hidden;
}
.oac-checkin-empty {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1.6;
  opacity: 0.7;
}
`

function CheckinPanel(props: { ctx: GuiContext }) {
  const ctx = props.ctx
  const embed = ctx.main(DashboardEmbed)
  const url = () => dashboardUrl(ctx.options)
  const open = () => ctx.system.openExternal(url())
  const copy = () => void ctx.system.copy(url())
  return (
    <div class="oac-checkin-panel">
      <div class="oac-checkin-toolbar">
        <ctx.ui.Button variant="ghost" onClick={copy}>{ctx.t("button.copy")}</ctx.ui.Button>
        <ctx.ui.Button variant="ghost" onClick={open}>{ctx.t("button.open")}</ctx.ui.Button>
      </div>
      <Show when={embed.state()} fallback={<div class="oac-checkin-empty">{ctx.t("embed.loading")}</div>}>
        {(id) => (
          <ctx.embeds.View id={id()} visible={true} page={url()} class="oac-checkin-embed" />
        )}
      </Show>
    </div>
  )
}

export default Plugin.define({
  i18n: {
    en: {
      "panel.title": "Paopao Hand",
      "button.open": "Open in browser",
      "button.copy": "Copy URL",
      "embed.loading": "Loading check-in dashboard…",
      "command.open": "Paopao Hand: Open dashboard",
      "menu.open": "Paopao Hand",
      "titlebar.label": "泡泡之手",
    },
    zh: {
      "panel.title": "泡泡之手",
      "button.open": "浏览器打开",
      "button.copy": "复制地址",
      "embed.loading": "正在加载签到面板…",
      "command.open": "泡泡之手：打开面板",
      "menu.open": "泡泡之手",
      "titlebar.label": "泡泡之手",
    },
    "zh-CN": {
      "panel.title": "泡泡之手",
      "button.open": "浏览器打开",
      "button.copy": "复制地址",
      "embed.loading": "正在加载签到面板…",
      "command.open": "泡泡之手：打开面板",
      "menu.open": "泡泡之手",
      "titlebar.label": "泡泡之手",
    },
  },

  setup(ctx) {
    ctx.add(Style, styles)

    const tab: PanelTab = {
      id: PANEL_ID,
      get title() {
        return ctx.t("panel.title")
      },
      pinned: true,
      fallback: true,
    }

    const openPanel = () => {
      const session = ctx.sessions.current()
      if (session) {
        ctx.layout.open(ctx.id + ":" + PANEL_ID, session, { tab: "select", background: true })
      }
    }
    const openDashboard = () => ctx.system.openExternal(dashboardUrl(ctx.options))

    ctx.add(Panel, {
      id: "dashboard",
      region: "side",
      width: 440,
      mobile: {
        get title() {
          return ctx.t("panel.title")
        },
        order: 45,
        kind: "menu",
      },
      list: () => [tab],
      render: () => <CheckinPanel ctx={ctx} />,
    })

    ctx.add(MenuItem, {
      menu: "session.panel",
      id: "dashboard",
      get title() {
        return ctx.t("menu.open")
      },
      run: openPanel,
    })

    ctx.add(TitlebarItem, () => ({
      id: "open-dashboard",
      get label() {
        return ctx.t("titlebar.label")
      },
      run: openDashboard,
    }))

    ctx.add(Command, () => ({
      id: "open-dashboard",
      get title() {
        return ctx.t("command.open")
      },
      keywords: "签到 面板 checkin dashboard",
      featured: true as const,
      run: openDashboard,
    }))
  },

  async main(ctx) {
    const { WebContentsView } = await import("electron")
    const embeds = new Map<number, { readonly id: string; dispose(): void }>()
    let changed: ((window?: number) => void) | undefined

    const create = (window: BrowserWindow) => {
      if (embeds.has(window.id)) return
      const view = new WebContentsView({
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      })
      void view.webContents.loadURL(dashboardUrl(ctx.options))
      const embed = ctx.embeds.create(view, window)
      embeds.set(window.id, embed)
      changed?.(window.id)
    }

    const provider = ctx.provide(DashboardEmbed, {
      state: (window) => (typeof window === "number" ? embeds.get(window)?.id ?? "" : ""),
    })
    changed = (window) => provider.changed(window)

    for (const window of ctx.windows.list()) create(window)
    ctx.windows.on("open", create)

    ctx.onCleanup(() => {
      for (const embed of embeds.values()) embed.dispose()
      embeds.clear()
    })
  },
})
