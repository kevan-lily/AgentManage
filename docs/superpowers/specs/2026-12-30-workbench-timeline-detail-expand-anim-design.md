---
需求编号: REQ-20261230-WORKBENCH-TIMELINE-DETAIL-EXPAND
规格编号: SPEC-20261230-WORKBENCH-TIMELINE-DETAIL-EXPAND-V1
版本: v1.1（v1.0 点击节点放大展开；v1.1 再次点击已选中节点收起详情卡，带反向收缩动画）
日期: 2026-12-30
covers: 工作台任务时间线点击节点卡片时，下方任务详情卡从被点击节点位置与尺寸放大飞出，到位后在下方展开；再次点击已选中的节点收起详情卡（反向收缩）；丝滑过渡（FLIP 克隆飞行 + 到位后高度平滑展开）
状态: 已实施待验收（2026-12-30）
---

# 任务详情卡从节点放大展开动效规格

## 1. 背景与目标

1.1 用户要求：时间线下面的任务节点明细卡片改交互——点击时间线节点卡片时，从节点开始放大卡片，最后在下面展开，过程要丝滑；再点击已选中的节点卡片要收起详情卡。

1.2 目标：点击任务节点卡片（或时间点圆点）切换选中任务时，详情卡以被点击节点的位置与尺寸为起点，克隆一张详情卡沿缓出曲线放大并下落到详情卡最终位置与尺寸（440ms）；到位后若最近会话数据异步到达使真实详情卡更高，再从到位高度平滑展开到实际高度（180ms），衔接不跳变。再次点击当前已选中的节点卡片（或圆点）时收起详情卡：克隆从卡片位置缩回被点击节点位置并淡出（300ms），结束后隐藏真实详情卡，节点取消高亮。

1.3 非目标：不改详情卡内容、字段与布局；不改数据拉取与轮询；不改后端 RPC 与 `plugin/`；不改时间线滚动、缩放；首屏默认选中的详情卡不做动画；不引入第三方动画库；点击输出文档 chip 等非节点点击调用只选中展开、不触发收起。

## 2. 接口规格

2.1 不新增、不修改任何后端 RPC 接口；不改 `plugin/`。

2.2 前端内部函数契约（`src/components/session/SessionGraphCanvas.vue`）：
- `toggleTask(index, ev)`：节点卡片与时间点圆点的点击回调为 `@click="toggleTask(it.index, $event)"`；若已有选中的详情卡、`activeIndex === index` 且当前不在收起动画中（`!detailClosing`），调用 `collapseDetail(index, ev)`；否则调用 `selectTask(index, ev)`。
- `selectTask(index, ev)`：记录点击起点矩形、`selectedIndex.value = index`、`detailCollapsed.value = false`；选中索引更新后在 `nextTick` 内先 `scrollToItem(index)` 再调用 `playDetailExpand(fromRect)`。
- `collapseDetail(index, ev)`：取详情卡矩形，克隆当前详情卡（`createDetailGhost(el, cardRect)`）从卡片位置 `translate(0, 0) scale(1, 1)`、`opacity: 1`、圆角 `12px` 反向缩回被点击节点矩形并淡出到 `opacity: 0`、圆角 `20px 10px 10px 20px`（300ms、`cubic-bezier(0.4, 0, 0.2, 1)`）；期间 `detailClosing = true`、真实卡 `visibility: hidden`；结束置 `detailCollapsed.value = true` 并 `clearDetailMotion()`。
- `clickedNodeRect(ev)`：返回 `{ left, top, width, height }`，无事件目标或宽高非正时返回 `null`。
- `playDetailExpand(fromRect)`：克隆详情卡（`el.cloneNode(true)`）为飞行克隆，挂到 `document.body`、`position: fixed`、`z-index: 60`、`pointer-events: none`、`aria-hidden="true"`；起点为点击节点矩形（`translate(dx, dy) scale(sx, sy)`，圆角 `20px 10px 10px 20px`、透明度 0.4），终点为详情卡自身矩形（`translate(0, 0) scale(1, 1)`、圆角 `12px`、透明度 1）；动画 440ms、缓动 `cubic-bezier(0.22, 1, 0.36, 1)`、`fill: forwards`。飞行期间真实详情卡 `visibility: hidden` 占位，结束后移除克隆并恢复可见。
- `expandDetailHeight(fromHeight)`：真实卡显示后若当前高度大于动画目标高度 4px 以上，用 180ms 从 `fromHeight` 高度动画到实际高度（`box-sizing: border-box`、`overflow: hidden`），结束后自然恢复。
- `clearDetailMotion()`：取消在途动画（清空 `onfinish`/`oncancel` 后 `cancel()`）、移除飞行克隆、恢复详情卡 `visibility`；连续点击时先清理上一次动画；`onBeforeUnmount` 中同样调用。

2.3 详情卡 `<section class="sg-task-detail">` 增加 `ref="detailRef"`，用于测量动画起点/终点矩形。详情卡挂载条件仍为 `v-if="selectedItem"`；`activeIndex` 在 `detailCollapsed` 为真时返回 -1，使 `selectedItem` 为 null（详情卡不渲染、节点不高亮）。切换根会话时重置 `selectedIndex = null` 与 `detailCollapsed = false`。

2.4 浏览器 API：`getBoundingClientRect`、`cloneNode`、`Element.animate`、`matchMedia('(prefers-reduced-motion: reduce)')`。

## 3. 字段校验规则

3.1 起点矩形宽高必须大于 0，否则不播放动画。
3.2 终点矩形（详情卡）宽高必须大于 0，否则不播放动画。
3.3 `document` 不存在或 `el.animate` 不是函数时跳过动画（详情卡直接显示）。
3.4 `prefers-reduced-motion: reduce` 为真时不播放动画。
3.5 高度展开仅在 `nowRect.height > fromHeight + 4` 时触发；差值不超过 4px 不播放。
3.6 连续点击会先 `clearDetailMotion()` 取消旧动画并移除旧克隆，避免克隆叠加。
3.7 飞行克隆必须挂在 `document.body` 并使用 `position: fixed`，避免被 `.graph-board` 的 `overflow: hidden` 裁剪或撑出横向滚动条。
3.8 组件卸载时清理飞行克隆与在途动画，不残留 DOM。
3.9 收起动画进行中再次点击同一节点按重新展开处理（`!detailClosing` 条件不满足时走 `selectTask`）；收起动画进行中点击其它节点也走 `selectTask`，先清理旧克隆再播放展开。
3.10 不支持 WAAPI、无节点矩形或 `prefers-reduced-motion: reduce` 时收起不播放动画，直接置 `detailCollapsed = true`。

## 4. 落库期望

不读写数据库、不写 localStorage、不调用写入类 RPC；动效状态仅为组件内存状态（`detailGhost`、`detailAnim`）。

## 5. 数据库设计

不涉及数据库表结构、索引、迁移脚本变更。

## 6. 验收标准

6.1 点击任一时间线节点卡片或时间点圆点：详情卡从节点矩形位置与尺寸起飞，440ms 内放大并下落到下方详情卡位置；飞行克隆挂在 body 下且为 fixed 定位，期间真实详情卡隐藏。
6.2 飞行到位后真实详情卡显示；若最近会话数据到达使卡片变高，从到位高度 180ms 平滑展开到实际高度，结束无样式残留。
6.3 连续点击或重复点击同一节点均可重放动效，旧克隆被清理；`prefers-reduced-motion: reduce` 下不播放；组件卸载无残留克隆或动画。
6.4 验证脚本断言更新并通过：`verify-session-graph-sfc.mjs`、`verify-session-graph.mjs`、`verify-project-docs-sfc.mjs`、`verify-workbench-project-docs-sfc.mjs`；`npm run build` 通过；无头 Chrome CDP 实测节点点击、圆点点击、旧克隆清理、真实卡恢复可见与高度展开动画均正常。
6.5 再次点击当前已选中的节点（或圆点）：克隆从详情卡位置 300ms 反向缩回节点位置并淡出；动画结束后详情卡不渲染、节点取消高亮、无残留克隆。再点同一节点可重新展开并高亮；点击输出文档 chip 不会收起详情卡。

## 变更记录

- v1.1（2026-12-30）：用户要求再次点击已选中的节点收起详情卡。新增 `detailCollapsed` / `detailClosing` 状态与 `toggleTask` / `collapseDetail`，收起用 300ms 反向收缩动画（卡片位置缩回节点位置并淡出），飞行克隆构造抽为 `createDetailGhost` 供展开与收起共用。
