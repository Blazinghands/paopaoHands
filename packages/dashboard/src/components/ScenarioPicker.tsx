import type { ReactNode } from "react"
import { t } from "../i18n"
import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  EyeIcon,
  GiftIcon,
  ListIcon,
  PlayIcon,
  RefreshIcon,
  SearchIcon,
  SparkIcon
} from "../icons"
import { SCENARIOS, SCENARIO_GROUPS } from "../scenarios"
import type { ScenarioGroup } from "../scenarios"

function scenarioIcon(value: string): ReactNode {
  switch (value) {
    case "checkin":
      return <CalendarIcon />
    case "quota":
      return <GiftIcon />
    case "activity":
      return <ListIcon />
    case "query":
      return <SearchIcon />
    case "sync":
      return <RefreshIcon />
    case "monitor":
      return <EyeIcon />
    case "remind":
      return <BellIcon />
    default:
      return <SparkIcon />
  }
}

function groupIcon(group: ScenarioGroup): ReactNode {
  if (group === "act") return <PlayIcon />
  if (group === "observe") return <EyeIcon />
  return <SparkIcon />
}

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
          <section className={`scenario-group scenario-group--${group.value}`} key={group.value}>
            <div className="scenario-group-head">
              <span className="scenario-group-icon" aria-hidden="true">{groupIcon(group.value)}</span>
              <div className="scenario-group-copy">
                <h4>{t(group.title)}</h4>
                <p>{t(group.hint)}</p>
              </div>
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
                    <span className="scenario-card-top">
                      <span className="scenario-icon" aria-hidden="true">{scenarioIcon(item.value)}</span>
                      <span className="scenario-check" aria-hidden="true">{active ? <CheckIcon /> : null}</span>
                    </span>
                    <strong>{t(item.label)}</strong>
                    <span className="scenario-desc">{t(item.description)}</span>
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
