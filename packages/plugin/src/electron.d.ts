declare module "electron" {
  export interface BrowserWindow {
    readonly id: number
  }
  export class WebContentsView {
    constructor(options?: { webPreferences?: Record<string, unknown> })
    readonly webContents: {
      loadURL(url: string): Promise<void>
    }
  }
}
