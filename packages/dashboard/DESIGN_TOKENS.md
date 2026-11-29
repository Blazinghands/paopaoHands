# DESIGN_TOKENS — 泡泡之手 / Quiet Console

主题说明：默认中性，唯一强调色为低饱和蓝；中性色承担全部结构与层级，强调色只用于单一主行动与当前位置。深色反转底色与文字，强调色明度上调一档。间距、字号、圆角、动效不随主题变化。

## 颜色（唯一可变层）

| Token | 浅色 | 深色 | 硬约束 |
| --- | --- | --- | --- |
| --bg | #FFFFFF | #121314 | 中性，饱和度 ≤ 6% |
| --surface | #F5F5F5 | #1C1D1F | 仅输入 / 代码 / 骨架背景，不做装饰卡片 |
| --border | #EFEFEF | #242628 | 与 bg 明度差 ≤ 8%，仅必要分割 |
| --text-primary | #1D1E20 | #F2F3F3 | 对 bg ≥ 12:1 |
| --text-secondary | #6B7078 | #9A9DA4 | 对 bg ≥ 4.5:1 |
| --accent | #3B5CCC | #8095E6 | 单一色相，S ≤ 70% |
| --accent-ink | #FFFFFF | #0E1014 | 对 accent ≥ 4.5:1 |
| --focus | #3B5CCC | #8095E6 | 2px + 2px 偏移 |
| --success | #1F7A46 | #4CC38A | 仅数据语义，同屏 ≤ 2 |
| --danger | #B4343E | #E08A92 | 仅数据语义，同屏 ≤ 2 |
| --overlay | rgba(18,19,20,.32) | rgba(0,0,0,.32) | 统一遮罩，无毛玻璃 |

## 固定规则层

- 间距：4 / 8 / 12 / 16 / 24 / 32 / 48 / 64
- 字号：14 / 16 / 18 / 24 / 40；行高 1.6 / 1.6 / 1.4 / 1.3 / 1.1
- 圆角：8 / 12 / 16 / 24；同页 ≤ 3 档
- 动效：仅 opacity / transform，120–200ms，cubic-bezier(.2,0,0,1)；reduced-motion 归零
- 字体：Geist 自托管 + font-display:swap + preload；中文回退 PingFang SC / HarmonyOS Sans / Noto Sans SC / sans-serif；数字 tabular-nums
- 图标：24 viewBox，本体 18px，线宽 1.5，currentColor，aria-hidden
- 断点：390 / 768 / 1024；手机页边距 24，桌面 48–64；表格只在 .table-wrap 内横向滚动
- 层级：0 / 10 / 100 / 200 / 300
- 焦点：2px --focus + 2px offset，禁止 outline:none
- 一屏仅一个实心主按钮；accent 实心面积 ≤ 10%，色块 ≤ 2 处
