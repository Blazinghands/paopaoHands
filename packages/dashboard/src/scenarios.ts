export interface Scenario {
  value: string
  label: string
  description: string
  goal: string
  success: string
  keywords: string[]
}

/** 面向普通用户的场景选项；文案避免网络术语，脚本匹配与提示词都从这里取。 */
export const SCENARIOS: Scenario[] = [
  {
    value: "checkin",
    label: "每日签到",
    description: "每天打开站点完成签到、打卡，领取当天的奖励。",
    goal: "每天完成一次签到，领取当天奖励；已经签到过时不要重复提交。",
    success: "页面或接口出现「签到成功」，或积分余额增加。",
    keywords: ["签到", "打卡", "checkin", "signin", "sign-in"]
  },
  {
    value: "quota",
    label: "领取额度",
    description: "每天领取免费额度、积分、优惠券或会员权益。",
    goal: "每天领取一次免费额度或权益，并记录领取后的余额。",
    success: "页面或接口提示领取成功，或余额明显增加。",
    keywords: ["额度", "领取", "积分", "coupon", "quota", "claim"]
  },
  {
    value: "activity",
    label: "完成日常任务",
    description: "完成浏览、回帖、观看等日常任务，拿到积分或成长值。",
    goal: "完成站点要求的日常任务，拿到对应积分或成长值。",
    success: "任务状态变为已完成，或积分增加。",
    keywords: ["任务", "回帖", "浏览", "活跃", "activity", "task"]
  },
  {
    value: "query",
    label: "查询余额",
    description: "只读取余额、积分、到期时间等数据，不修改任何内容。",
    goal: "定时读取账户余额、积分或有效期，并把结果记录下来。",
    success: "成功读到数值，且与页面或接口显示一致。",
    keywords: ["余额", "查询", "积分", "balance", "query", "status"]
  },
  {
    value: "sync",
    label: "同步数据",
    description: "定时把站点上的数据同步到自己的记录或报表里。",
    goal: "定时读取站点数据并保存为记录，不修改站点内容。",
    success: "接口返回成功，且读到的数据完整、条数合理。",
    keywords: ["同步", "导出", "报表", "数据", "sync", "export", "report"]
  },
  {
    value: "monitor",
    label: "监控变化",
    description: "盯着价格、库存或状态，发生变化时记录下来。",
    goal: "定时检查指定页面的价格、库存或状态，有变化时记录清楚。",
    success: "成功读到当前值，并能与上次结果比较。",
    keywords: ["监控", "价格", "库存", "变化", "monitor", "price", "stock"]
  },
  {
    value: "remind",
    label: "定时提醒",
    description: "到时间通过通知或 Webhook 发一条提醒。",
    goal: "到设定时间发送一条提醒，内容包含日期和待办事项。",
    success: "通知或接口返回成功。",
    keywords: ["提醒", "通知", "webhook", "remind", "notify"]
  },
  {
    value: "custom",
    label: "其他场景",
    description: "上面都不合适时，用自己的话描述要做什么。",
    goal: "",
    success: "",
    keywords: []
  }
]

export function scenarioByValue(value: string): Scenario {
  return SCENARIOS.find((item) => item.value === value) ?? SCENARIOS[0]!
}
