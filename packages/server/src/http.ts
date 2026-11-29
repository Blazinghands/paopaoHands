import axios from "axios"

export interface HttpOptions {
  headers?: Record<string, string>
  timeoutMs?: number
}

export interface HttpResponse {
  status: number
  data: string
  headers: Record<string, unknown>
}

/** 轻量 HTTP 客户端：带简单 CookieJar，足以复用站点 Cookie 做签到。 */
export class HttpClient {
  private readonly cookies = new Map<string, string>()

  constructor(
    private readonly signal: AbortSignal,
    cookieHeader = ""
  ) {
    this.setCookieHeader(cookieHeader)
  }

  setCookieHeader(header: string): void {
    for (const part of header.split(";")) {
      const index = part.indexOf("=")
      if (index <= 0) continue
      const key = part.slice(0, index).trim()
      const value = part.slice(index + 1).trim()
      if (key && value) this.cookies.set(key, value)
    }
  }

  private cookieHeader(): string {
    return Array.from(this.cookies.entries()).map(([key, value]) => `${key}=${value}`).join("; ")
  }

  private absorbSetCookie(value: unknown): void {
    const values = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : typeof value === "string" ? [value] : []
    for (const raw of values) {
      const pair = raw.split(";")[0] ?? ""
      const index = pair.indexOf("=")
      if (index <= 0) continue
      const key = pair.slice(0, index).trim()
      const content = pair.slice(index + 1).trim()
      if (content) this.cookies.set(key, content)
      else this.cookies.delete(key)
    }
  }

  async request(method: "GET" | "POST", url: string, body?: unknown, options: HttpOptions = {}): Promise<HttpResponse> {
    const response = await axios.request<string>({
      method,
      url,
      data: body,
      signal: this.signal,
      timeout: options.timeoutMs ?? 30_000,
      validateStatus: () => true,
      responseType: "text",
      transformResponse: [(data: string) => data],
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
        Accept: "application/json, text/plain, */*",
        ...(options.headers ?? {}),
        ...(this.cookies.size ? { Cookie: this.cookieHeader() } : {})
      }
    })
    this.absorbSetCookie(response.headers["set-cookie"])
    return {
      status: response.status,
      data: response.data,
      headers: response.headers as unknown as Record<string, unknown>
    }
  }

  get(url: string, options?: HttpOptions): Promise<HttpResponse> {
    return this.request("GET", url, undefined, options)
  }

  post(url: string, body?: unknown, options?: HttpOptions): Promise<HttpResponse> {
    return this.request("POST", url, body, { ...options, headers: { "Content-Type": "application/json", ...options?.headers } })
  }
}

export function parseMaybeJson<T>(data: string): T | undefined {
  try {
    return JSON.parse(data) as T
  } catch {
    return undefined
  }
}
