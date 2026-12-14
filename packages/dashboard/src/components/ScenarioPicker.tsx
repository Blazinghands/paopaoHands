import { t } from "../i18n"
import { CheckIcon } from "../icons"
import { SCENARIOS, SCENARIO_GROUPS } from "../scenarios"

/** 按「做动作 / 只查看 / 其他」分组的场景选择，向导与提示词弹窗共用。 */
export function ScenarioPicker({
  value,
  onChange
}: {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="scenario-groups">
      {SCENARIO_GROUPS.map((group) => {
        const items = SCENARIOS.filter((item) => item.group === group.value)
        if (items.length === 0) return null
        return (
          <section className="scenario-group" key={group.value}>
            <div className="scenario-group-head">
              <h4>{t(group.title)}</h4>
              <p>{t(group.hint)}</p>
            </div>
            <div className={`scenario-grid scenario-grid--${group.columns}`}>
              {items.map((item) => {
                const active = value === item.value
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={"choice-card scenario-card" + (active ? " is-active" : "")}
                    aria-pressed={active}
                    onClick={() => onChange(item.value)}
                  >
                    <span className="scenario-check" aria-hidden="true">{active ? <CheckIcon /> : null}</span>
                    <strong>{t(item.label)}</strong>
                    <span>{t(item.description)}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
