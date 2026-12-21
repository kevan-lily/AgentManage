<!--
  AgentRoleFx：岗位专属装饰动效（会话关系图节点、子会话弹窗头像外圈共用）
  - 8 类岗位特效：cto（双光环旋转）/ frontend（双波浪流动）/ backend（数据柱脉冲）/
    tester（雷达扫描）/ dba（数据圆盘高光流动）/ git_admin（分支折线流动）/
    architect（轨道旋转）/ generic（柔光点呼吸）
  - 非运行节点低透明点缀（.55），运行中（active）加强到 .95
  - 全部持续动画在 prefers-reduced-motion: reduce 下关闭
-->
<template>
  <span class="role-fx" :class="['fx-' + fxSafe, { 'is-active': active }]" :style="{ '--fx-color': fxColor }" aria-hidden="true">
    <!-- 首席技术官：金色双光环旋转 -->
    <svg v-if="fxSafe === 'cto'" class="fx-svg" viewBox="0 0 48 48">
      <circle class="cto-ring cto-ring-outer" cx="24" cy="24" r="21" fill="none" stroke="var(--fx-color)" stroke-width="1.6" stroke-dasharray="5 4" />
      <circle class="cto-ring cto-ring-inner" cx="24" cy="24" r="15" fill="none" stroke="var(--fx-color)" stroke-width="1.2" stroke-dasharray="3 5" />
    </svg>
    <!-- 前端工程师：双波浪线流动 -->
    <svg v-else-if="fxSafe === 'frontend'" class="fx-svg" viewBox="0 0 48 48">
      <path class="fe-wave fe-wave-1" d="M2 20 Q 8 13 14 20 T 26 20 T 38 20 T 50 20" fill="none" stroke="var(--fx-color)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="8 5" />
      <path class="fe-wave fe-wave-2" d="M-2 32 Q 4 25 10 32 T 22 32 T 34 32 T 46 32" fill="none" stroke="var(--fx-color)" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="6 5" />
    </svg>
    <!-- 后端工程师：三根数据柱脉冲 -->
    <svg v-else-if="fxSafe === 'backend'" class="fx-svg" viewBox="0 0 48 48">
      <rect class="be-bar be-bar-1" x="12" y="22" width="5" height="16" rx="1.5" fill="var(--fx-color)" />
      <rect class="be-bar be-bar-2" x="21.5" y="22" width="5" height="16" rx="1.5" fill="var(--fx-color)" />
      <rect class="be-bar be-bar-3" x="31" y="22" width="5" height="16" rx="1.5" fill="var(--fx-color)" />
    </svg>
    <!-- 测试工程师：红色雷达扫描 -->
    <svg v-else-if="fxSafe === 'tester'" class="fx-svg" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="20" fill="none" stroke="var(--fx-color)" stroke-width="1" stroke-opacity="0.4" />
      <circle cx="24" cy="24" r="13" fill="none" stroke="var(--fx-color)" stroke-width="1" stroke-opacity="0.4" />
      <path class="te-sweep" d="M24 24 L24 4 A20 20 0 0 1 40.3 14.2 Z" fill="var(--fx-color)" fill-opacity="0.35" />
      <circle cx="24" cy="24" r="2" fill="var(--fx-color)" />
    </svg>
    <!-- DBA：数据圆盘叠层 + 高光流动 -->
    <svg v-else-if="fxSafe === 'dba'" class="fx-svg" viewBox="0 0 48 48">
      <ellipse cx="24" cy="14" rx="15" ry="5" fill="none" stroke="var(--fx-color)" stroke-width="1.6" />
      <path d="M9 14 V 24 A 15 5 0 0 0 39 24 V 14" fill="none" stroke="var(--fx-color)" stroke-width="1.2" stroke-opacity="0.75" />
      <path d="M9 24 V 34 A 15 5 0 0 0 39 34 V 24" fill="none" stroke="var(--fx-color)" stroke-width="1.2" stroke-opacity="0.55" />
      <ellipse class="db-light" cx="24" cy="19" rx="4" ry="1.6" fill="var(--fx-color)" />
      <circle class="db-dot" cx="24" cy="14" r="1.6" fill="var(--fx-color)" />
    </svg>
    <!-- Git 管理员：分支折线虚线流动 -->
    <svg v-else-if="fxSafe === 'git_admin'" class="fx-svg" viewBox="0 0 48 48">
      <path class="git-branch" d="M10 38 V 22 L 24 12 L 38 22 V 38" fill="none" stroke="var(--fx-color)" stroke-width="1.8" stroke-dasharray="5 4" stroke-linecap="round" />
      <circle cx="10" cy="38" r="2.4" fill="var(--fx-color)" />
      <circle cx="24" cy="12" r="2.4" fill="var(--fx-color)" />
      <circle cx="38" cy="38" r="2.4" fill="var(--fx-color)" />
    </svg>
    <!-- 架构师：旋转轨道 + 星点 -->
    <svg v-else-if="fxSafe === 'architect'" class="fx-svg" viewBox="0 0 48 48">
      <g class="ar-orbit">
        <ellipse cx="24" cy="24" rx="21" ry="8" fill="none" stroke="var(--fx-color)" stroke-width="1.4" transform="rotate(-24 24 24)" />
        <circle cx="42" cy="16" r="2.2" fill="var(--fx-color)" />
      </g>
      <circle cx="24" cy="24" r="2.6" fill="var(--fx-color)" fill-opacity="0.8" />
    </svg>
    <!-- 通用/其它岗位：柔光点呼吸 -->
    <svg v-else class="fx-svg" viewBox="0 0 48 48">
      <circle class="ge-dot ge-dot-1" cx="24" cy="24" r="1.8" fill="var(--fx-color)" />
      <circle class="ge-dot ge-dot-2" cx="38" cy="12" r="1.5" fill="var(--fx-color)" />
      <circle class="ge-dot ge-dot-3" cx="10" cy="38" r="1.4" fill="var(--fx-color)" />
    </svg>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { ROLE_COLORS } from '../../utils/sessionGraph.js'

// 合法特效类型（与 ROLE_COLORS 的岗位 key 一一对应）
const FX_LIST = ['cto', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'architect', 'generic']

const props = defineProps({
  // 特效类型：岗位 key 或 generic（非法值兜底 generic）
  fx: { type: String, default: 'generic' },
  // 主色（#RRGGBB；非法值回退岗位默认色）
  color: { type: String, default: '' },
  // 是否运行中（增强透明度）
  active: { type: Boolean, default: false }
})

const fxSafe = computed(() => (FX_LIST.includes(props.fx) ? props.fx : 'generic'))

const fxColor = computed(() => {
  const c = typeof props.color === 'string' ? props.color.trim() : ''
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c
  return ROLE_COLORS[fxSafe.value] || ROLE_COLORS.generic
})
</script>

<style scoped>
.role-fx {
  position: absolute;
  inset: 0;
  display: block;
  pointer-events: none;
  opacity: 0.55;
  transition: opacity 0.3s ease;
}
.role-fx.is-active {
  opacity: 0.95;
}
.fx-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
}

/* 首席技术官：双光环反向旋转 */
.cto-ring {
  transform-origin: 24px 24px;
}
.cto-ring-outer {
  animation: sg-spin 8s linear infinite;
}
.cto-ring-inner {
  animation: sg-spin-reverse 5s linear infinite;
}

/* 前端工程师：双波浪虚线流动 */
.fe-wave {
  animation: sg-dash 1.6s linear infinite;
}
.fe-wave-2 {
  animation-duration: 2.1s;
  animation-direction: reverse;
}

/* 后端工程师：三根数据柱高低脉冲 */
.be-bar {
  transform-origin: 24px 38px;
  animation: sg-bar 1.1s ease-in-out infinite;
}
.be-bar-2 {
  animation-delay: 0.2s;
}
.be-bar-3 {
  animation-delay: 0.4s;
}

/* 测试工程师：雷达扫描 */
.te-sweep {
  transform-origin: 24px 24px;
  animation: sg-spin 2.2s linear infinite;
}

/* DBA：高光上下流动 */
.db-light {
  animation: sg-db-flow 1.6s ease-in-out infinite;
}
.db-dot {
  animation: sg-breathe 1.6s ease-in-out infinite;
}

/* Git 管理员：分支折线虚线流动 */
.git-branch {
  animation: sg-dash 1.4s linear infinite;
}

/* 架构师：轨道旋转 */
.ar-orbit {
  transform-origin: 24px 24px;
  animation: sg-spin 6s linear infinite;
}

/* 通用：柔光点呼吸 */
.ge-dot {
  animation: sg-breathe 2s ease-in-out infinite;
}
.ge-dot-2 {
  animation-delay: 0.5s;
}
.ge-dot-3 {
  animation-delay: 1s;
}

@keyframes sg-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes sg-spin-reverse {
  from { transform: rotate(360deg); }
  to { transform: rotate(0deg); }
}
@keyframes sg-dash {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: -24; }
}
@keyframes sg-bar {
  0%, 100% { transform: scaleY(0.45); }
  50% { transform: scaleY(1); }
}
@keyframes sg-db-flow {
  0%, 100% { transform: translateY(0); opacity: 0.35; }
  50% { transform: translateY(18px); opacity: 1; }
}
@keyframes sg-breathe {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .role-fx *,
  .role-fx {
    animation: none !important;
  }
}
</style>
