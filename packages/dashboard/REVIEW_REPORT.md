# 评审报告：泡泡之手 Web 面板

日期：2026-11-28
页面类型：后台仪表盘 / 管理台
技术栈：React 19 + Vite 7 + TypeScript（沿用项目既有栈，未引入 Tailwind/shadcn）

评分：需求契合 18/20 ｜ 系统一致 14/15 ｜ 布局与响应式 14/15 ｜ 组件与代码质量 13/15 ｜ 动效 9/10 ｜ 无障碍 13/15 ｜ 验证证据 6/10 ＝ 87/100

结论：小修后上线

## 交付

- 主题说明与 Token 表：`DESIGN_TOKENS.md`
- 严格遵循 design.md 的固定规则层：间距 4/8/12/16/24/32/48/64；字号 14/16/18/24/40；圆角 8/12/16/24；动效仅 opacity/transform 120–200ms 并支持 reduced-motion。
- 视觉重做：Geist 自托管 + 中文回退统一行高，全面 tabular-nums；移除第二字体族造成的嵌合感；以留白、字重、对齐建立层级，不使用卡片嵌套。
- 数据列表：56px 行高、单一表头下划线、数值右对齐等宽、状态与进度语义色克制、hover/focus 才显露次要操作；表格只在自身容器横向滚动。
- 任务管理：任务名与「详情」打开任务抽屉，概览/运行记录双视图；运行记录时间线可点击直达日志，显示目标值与实际达成。
- 凭证库：搜索、引用任务展示、全高抽屉编辑器；字段逐行显示/隐藏、重复键校验、引用任务清单、保存/取消动作区。
- 动效：视图切换、抽屉进入、标签切换、进度条均为 opacity/transform；无渐变、无阴影、无装饰动效。

## 问题清单

| 严重度 | 位置 | 问题 | 修复建议 | 状态 |
| --- | --- | --- | --- | --- |
| 低 | 脚本粘贴 | 词法括号配对为轻量检查，非完整 AST 解析 | 可在后续引入 parser | 已知限制 |
| 低 | 验证 | 未接入 Storybook 与 axe 自动扫描 | 后续补 stories/axe | 已知限制 |
| 低 | 图表 | 活动图为纯 CSS 堆叠柱，已提供数据表格入口 | 保持 | 已接受 |

## 验证命令

- `npm run build`（shared → dashboard → server → plugin）通过
- `npx tsc --noEmit -p packages/dashboard/tsconfig.json` 通过
- `npx vite build`（packages/dashboard）通过，产物 `assets/index-CBqhA3-N.css` / `assets/index-DfPdy5q6.js`

## 已知限制

- 未运行 Storybook / axe-core / Playwright 三浏览器矩阵；视觉验收在内置浏览器按 390/768/1440、浅/深主题人工复核。
- 桌面 GUI 侧栏入口依赖 OpenCode Desktop 加载插件 GUI part；若被其他 GUI 插件占用，使用桌面快捷方式「泡泡之手.url」或浏览器面板地址进入。
