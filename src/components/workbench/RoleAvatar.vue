<!--
  RoleAvatar：岗位色头像卡片（2026-12-23 用户要求：按岗位颜色区分头像卡片，全项目统一替换裸头像）
  - 外框默认圆角方形卡片（`round` 为 true 时 50% 正圆，供时间线统计头像使用），底色与边框取岗位色（AGENT_ROLES.color），未知或空岗位回退中性灰 #90A4AE
  - 内部复用 AvatarIcon 卡通头像（边长 = 卡片边长 × 0.76），保留皇冠与 working 打字动效
  - working 时外圈叠加岗位色脉冲光环；prefers-reduced-motion 下关闭脉冲动画
  - 颜色透明度优先用 color-mix 实现，不支持时回退白底 + 岗位色实线边框
-->
<template>
  <span class="role-avatar" :class="{ 'is-working': working }" :style="cardStyle">
    <AvatarIcon :role-key="roleKey" :agent-name="agentName" :size="avatarSize" :working="working" />
  </span>
</template>

<script setup>
import { computed } from 'vue'
import AvatarIcon from './AvatarIcon.vue'
import { AGENT_ROLES } from '../../constants/agentRoles.js'

const props = defineProps({
  // 岗位 key（与 constants/agentRoles.js 的 AGENT_ROLES.key 对齐）
  roleKey: { type: String, default: '' },
  // agent id：透传给 AvatarIcon 决定皇冠等专属标识
  agentName: { type: String, default: '' },
  // 卡片外框边长（px）
  size: { type: Number, default: 32 },
  // 是否运行中：外圈岗位色脉冲光环 + 内部打字动效
  working: { type: Boolean, default: false },
  // 是否圆形头像（2026-12-24 用户要求：时间线 agent 统计头像改圆形；默认仍为圆角方形卡片）
  round: { type: Boolean, default: false }
})

// 未知岗位统一回退中性灰
const FALLBACK_COLOR = '#90A4AE'

// 岗位主色：按 roleKey 查岗位模板配色，非法入参回退灰色
const roleColor = computed(() => {
  const key = typeof props.roleKey === 'string' ? props.roleKey : ''
  if (!key) return FALLBACK_COLOR
  const role = Array.isArray(AGENT_ROLES) ? AGENT_ROLES.find((r) => r && r.key === key) : null
  return role && typeof role.color === 'string' && role.color ? role.color : FALLBACK_COLOR
})

// 卡片边长：非有限数值回退 32，限制在 16~96px，避免异常入参撑破布局
const cardSize = computed(() => {
  const n = Number(props.size)
  if (!Number.isFinite(n)) return 32
  return Math.min(96, Math.max(16, Math.round(n)))
})

// 内部卡通头像边长：卡片边长 × 0.76，最小 12px
const avatarSize = computed(() => Math.max(12, Math.round(cardSize.value * 0.76)))

const cardStyle = computed(() => ({
  width: cardSize.value + 'px',
  height: cardSize.value + 'px',
  borderRadius: props.round ? '50%' : Math.round(cardSize.value * 0.3) + 'px',
  '--ra-color': roleColor.value
}))
</script>

<style scoped>
.role-avatar {
  position: relative;
  flex: none;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--ra-color, #90a4ae);
  background: var(--am-bg-card); /* 白天 #fff 回退底（不支持 color-mix 时生效），夜间随主题切换 */
  vertical-align: middle;
}

/* 支持 color-mix 时使用岗位色浅渐变底与半透明边框（不支持则保持上面的白底实线边框） */
@supports (background: color-mix(in srgb, red 10%, white)) {
  .role-avatar {
    border-color: color-mix(in srgb, var(--ra-color, #90a4ae) 55%, transparent);
    background: linear-gradient(
      135deg,
      color-mix(in srgb, var(--ra-color, #90a4ae) 14%, white),
      color-mix(in srgb, var(--ra-color, #90a4ae) 3%, white)
    );
  }
}

/* 运行中：卡片整体上下弹跳 + 轻微放大（2026-12-29 用户要求跳动特效更明显），
   外圈岗位色脉冲光环同步加强：时间线任务节点（26px）与时间线头顶 agent 列表（22px）一眼可见 */
.role-avatar.is-working {
  animation: ra-bounce 0.75s ease-in-out infinite;
  z-index: 1;
}

@keyframes ra-bounce {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  50% {
    transform: translateY(-5px) scale(1.1);
  }
}

/* 运行中：卡片外圈岗位色脉冲光环（不影响内部头像动效） */
.role-avatar.is-working::after {
  content: '';
  position: absolute;
  inset: -4px;
  border: 2px solid var(--ra-color, #90a4ae);
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
  animation: ra-pulse 1.2s ease-out infinite;
}

@keyframes ra-pulse {
  0% {
    opacity: 0.85;
    transform: scale(0.9);
  }
  70% {
    opacity: 0;
    transform: scale(1.45);
  }
  100% {
    opacity: 0;
    transform: scale(1.45);
  }
}

@media (prefers-reduced-motion: reduce) {
  .role-avatar.is-working,
  .role-avatar.is-working::after {
    animation: none;
  }
}
</style>
