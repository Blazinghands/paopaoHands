const RETRY_OPTIONS = [0, 1, 2, 3, 5]
const DELAY_OPTIONS = [
  { label: "30 秒", value: 30_000 },
  { label: "1 分钟", value: 60_000 },
  { label: "2 分钟", value: 120_000 },
  { label: "5 分钟", value: 300_000 },
  { label: "10 分钟", value: 600_000 }
]

function delayLabel(value: number): string {
  return DELAY_OPTIONS.find((item) => item.value === value)?.label ?? Math.round(value / 1000) + " 秒"
}

/** 失败后的重试策略：次数与间隔都用选项，不要求用户理解退避算法。 */
export function RetryPolicy({
  retries,
  delayMs,
  onChange,
  onDelayChange
}: {
  retries: number
  delayMs: number
  onChange: (retries: number) => void
  onDelayChange: (delayMs: number) => void
}) {
  const delay = DELAY_OPTIONS.some((item) => item.value === delayMs) ? delayMs : 60_000

  return (
    <div className="retry-policy">
      <div className="retry-row">
        <span className="retry-label">失败后重试</span>
        <div className="segmented segmented--sm" role="group" aria-label="失败后重试次数">
          {RETRY_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={"segmented-item" + (retries === value ? " is-active" : "")}
              aria-pressed={retries === value}
              onClick={() => onChange(value)}
            >
              {value === 0 ? "不重试" : value + " 次"}
            </button>
          ))}
        </div>
      </div>
      {retries > 0 ? (
        <div className="retry-row">
          <span className="retry-label">每次间隔</span>
          <div className="segmented segmented--sm" role="group" aria-label="重试间隔">
            {DELAY_OPTIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={"segmented-item" + (delay === item.value ? " is-active" : "")}
                aria-pressed={delay === item.value}
                onClick={() => onDelayChange(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <p className="field-help">
        {retries === 0
          ? "失败就记为失败，不自动重试。适合站点有严格频率限制的情况。"
          : "失败后会最多再试 " + retries + " 次，每次间隔 " + delayLabel(delay) + "；全部失败才记录为失败。"}
      </p>
    </div>
  )
}
