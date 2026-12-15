<!--
  AvatarIcon：Agent 工位卡通头像（工位卡 / 简报卡 / 任务栏共用）
  - 内置 8 个岗位形象，key 与 constants/agentRoles.js 的 AGENT_ROLES 一一对应，未命中走 default 兜底
  - 配色基调取岗位 color（身体/头饰/特征物同源），改 agentRoles 配色头像自动跟随
  - crownVisible 从非 setup 块导出，徽章逻辑与校验脚本可直接 import，皇冠判定不散落
-->
<template>
  <!-- viewBox 统一 0 0 96 96，宽高跟随 size 等比缩放 -->
  <svg
    class="avatar-icon"
    :width="size"
    :height="size"
    viewBox="0 0 96 96"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    :aria-label="avatarLabel"
  >
    <!-- 岗位形象：片段为组件内静态常量（不含用户输入），v-html 注入省去 9 套模板分支 -->
    <g class="avatar-figure" v-html="figureHtml" />
    <!-- 金色皇冠：仅 agentName 命中 lizhengkai_skill 时叠加 -->
    <g v-if="crown" class="avatar-crown" v-html="CROWN_SVG" />
  </svg>
</template>

<script>
// 皇冠显隐纯函数：组件内部与徽章逻辑（工位卡 / 任务栏）共用同一判定，
// 放非 setup 块导出以便外部模块直接 import（双 script 块编译后合并为同一模块作用域）
export function crownVisible(name) {
  return name === 'lizhengkai_skill'
}
</script>

<script setup>
import { computed } from 'vue'
import { AGENT_ROLES } from '../../constants/agentRoles.js'

// 皮肤与五官共享色：所有形象同一张脸，岗位辨识只靠配色与特征物
const SKIN = '#FFD9B5'
const INK = '#4E342E'
const BLUSH = '#F48FB1'

// roleKey 未命中时的兜底配色（中性蓝灰，不带任何岗位倾向）
const DEFAULT_COLOR = '#90A4AE'

/**
 * 基础人形：圆肩身体 + 圆脸 + 眼睛/微笑/腮红，8 个岗位形象与默认形象共享这份脸。
 * @param {string} c 岗位配色（身体主色）
 */
const baseBody = (c) => `
  <!-- 身体（圆肩） -->
  <path d="M28 96 L28 84 Q28 72 40 72 L56 72 Q68 72 68 84 L68 96 Z" fill="${c}"/>
  <!-- 脖子 -->
  <rect x="43" y="60" width="10" height="14" fill="${SKIN}"/>
  <!-- 耳朵 -->
  <circle cx="25" cy="45" r="4" fill="${SKIN}"/>
  <circle cx="71" cy="45" r="4" fill="${SKIN}"/>
  <!-- 圆脸 -->
  <circle cx="48" cy="44" r="22" fill="${SKIN}"/>
  <!-- 眼睛 -->
  <circle cx="40" cy="43" r="2.8" fill="${INK}"/>
  <circle cx="56" cy="43" r="2.8" fill="${INK}"/>
  <!-- 微笑 -->
  <path d="M41 52 Q48 58 55 52" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
  <!-- 腮红 -->
  <circle cx="33" cy="50" r="3.5" fill="${BLUSH}" opacity="0.5"/>
  <circle cx="63" cy="50" r="3.5" fill="${BLUSH}" opacity="0.5"/>
`

// 金色皇冠：三角冠三尖 + 底座横条 + 尖顶圆珠，简笔风格，叠加在头顶（y 4~27）
const CROWN_SVG = `
  <path d="M30 21 L35 10 L43 16 L48 7 L53 16 L61 10 L66 21 Z" fill="#FFD54F" stroke="#E2A93B" stroke-width="1.5" stroke-linejoin="round"/>
  <rect x="28" y="21" width="40" height="6" rx="2.5" fill="#FFD54F" stroke="#E2A93B" stroke-width="1.5"/>
  <circle cx="35" cy="9" r="2" fill="#FFD54F" stroke="#E2A93B" stroke-width="1"/>
  <circle cx="48" cy="6" r="2" fill="#FFD54F" stroke="#E2A93B" stroke-width="1"/>
  <circle cx="61" cy="9" r="2" fill="#FFD54F" stroke="#E2A93B" stroke-width="1"/>
`

// 8 岗位形象 + default 兜底：body(c) 追加在该岗位配色的人形之上（头饰 + 特征物）
const AVATARS = {
  // 项目经理：黄色安全帽 + 胸前工牌
  pm: {
    label: '项目经理',
    body(c) {
      return baseBody(c) + `
        <!-- 安全帽：帽体 + 帽檐 + 顶部高光条 -->
        <path d="M28 25 Q28 11 48 11 Q68 11 68 25 Z" fill="${c}"/>
        <rect x="24" y="23" width="48" height="6" rx="3" fill="${c}"/>
        <rect x="45" y="11" width="6" height="9" rx="2" fill="#FFFFFF" opacity="0.55"/>
        <!-- 工牌：挂绳 + 白卡 + 岗位色块 -->
        <path d="M44 66 L42 76 M52 66 L54 76" stroke="#FFFFFF" stroke-width="1.6" fill="none"/>
        <rect x="39" y="75" width="18" height="14" rx="2" fill="#FFFFFF"/>
        <rect x="42" y="78" width="7" height="4" rx="1" fill="${c}"/>
        <path d="M42 85 L54 85 M42 88 L50 88" stroke="#B0BEC5" stroke-width="1.5"/>
      `
    }
  },
  // 前端工程师：头戴式耳机 + 笔记本电脑
  frontend: {
    label: '前端工程师',
    body(c) {
      return baseBody(c) + `
        <!-- 耳机：头弧 + 双耳罩（盖住耳朵） -->
        <path d="M25 44 Q25 17 48 17 Q71 17 71 44" fill="none" stroke="#455A64" stroke-width="3.5"/>
        <circle cx="25" cy="46" r="5.5" fill="#455A64"/>
        <circle cx="71" cy="46" r="5.5" fill="#455A64"/>
        <!-- 笔记本：屏幕 + 键盘底座（屏幕内容用岗位色半透明） -->
        <rect x="37" y="70" width="22" height="13" rx="2" fill="#37474F"/>
        <rect x="40" y="73" width="16" height="7" rx="1" fill="${c}" opacity="0.45"/>
        <path d="M33 83 L63 83 L67 91 L29 91 Z" fill="#546E7A"/>
      `
    }
  },
  // 后端工程师：刘海 + 右肩齿轮
  backend: {
    label: '后端工程师',
    body(c) {
      return baseBody(c) + `
        <!-- 头发：头顶弧形刘海 -->
        <path d="M26 42 Q26 20 48 20 Q70 20 70 42 Q64 28 48 28 Q32 28 26 42 Z" fill="#5D4037"/>
        <!-- 齿轮：中心环 + 四向齿 -->
        <circle cx="78" cy="80" r="6" fill="none" stroke="${c}" stroke-width="3"/>
        <circle cx="78" cy="80" r="1.8" fill="${c}"/>
        <path d="M78 71 L78 74 M78 86 L78 89 M69 80 L72 80 M84 80 L87 80" stroke="${c}" stroke-width="3.5"/>
      `
    }
  },
  // 测试工程师：头顶护目镜 + 锥形瓶试剂
  tester: {
    label: '测试工程师',
    body(c) {
      return baseBody(c) + `
        <!-- 护目镜：推到头顶的镜框 + 绕头带 -->
        <rect x="27" y="19" width="42" height="4" rx="2" fill="#455A64"/>
        <circle cx="48" cy="21" r="6.5" fill="#B3E5FC" stroke="#455A64" stroke-width="2.5"/>
        <!-- 锥形瓶：瓶口 + 瓶体 + 岗位色试剂 -->
        <rect x="57" y="63" width="5" height="9" fill="#E3F2FD" stroke="#90A4AE" stroke-width="1.5"/>
        <path d="M55 72 L64 72 L61 87 L58 87 Z" fill="#E3F2FD" stroke="#90A4AE" stroke-width="1.5"/>
        <path d="M58.6 80 L61.4 80 L61 85.5 L59 85.5 Z" fill="${c}"/>
      `
    }
  },
  // DBA：圆框眼镜 + 右肩三层数据库圆柱
  dba: {
    label: 'DBA',
    body(c) {
      return baseBody(c) + `
        <!-- 眼镜：双镜框套住眼睛 + 中梁 -->
        <circle cx="40" cy="43" r="5" fill="none" stroke="#546E7A" stroke-width="2"/>
        <circle cx="56" cy="43" r="5" fill="none" stroke="#546E7A" stroke-width="2"/>
        <path d="M45 43 L51 43" stroke="#546E7A" stroke-width="2"/>
        <!-- 数据库圆柱：侧壁 + 顶盘 + 分层弧线 -->
        <path d="M70 72 L70 84 Q70 87 78 87 Q86 87 86 84 L86 72 Z" fill="${c}"/>
        <ellipse cx="78" cy="72" rx="8" ry="3" fill="#FFFFFF" opacity="0.5"/>
        <path d="M70 78 Q78 81 86 78" fill="none" stroke="#FFFFFF" opacity="0.5" stroke-width="1.5"/>
      `
    }
  },
  // 安全审计：斜戴贝雷帽 + 胸前放大镜
  security: {
    label: '安全审计',
    body(c) {
      return baseBody(c) + `
        <!-- 贝雷帽：斜戴椭圆帽体 + 帽蒂 -->
        <g transform="rotate(-10 48 18)">
          <ellipse cx="48" cy="18" rx="20" ry="8.5" fill="${c}"/>
          <circle cx="48" cy="10" r="2.5" fill="${c}"/>
        </g>
        <!-- 放大镜：淡蓝镜片 + 白框白柄 -->
        <circle cx="39" cy="76" r="7.5" fill="#B3E5FC" opacity="0.9" stroke="#FFFFFF" stroke-width="2.5"/>
        <path d="M44.5 81.5 L51 88" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>
      `
    }
  },
  // 文档工程师：头顶斜插铅笔 + 胸前文稿
  docs: {
    label: '文档工程师',
    body(c) {
      return baseBody(c) + `
        <!-- 铅笔：尖朝上斜插在头顶侧（顺时针 28°） -->
        <g transform="rotate(28 48 18)">
          <path d="M44.5 12 L48 5 L51.5 12 Z" fill="#FFE0B2"/>
          <path d="M46.6 8 L48 5 L49.4 8 Z" fill="#6D4C41"/>
          <rect x="44.5" y="12" width="7" height="20" rx="1" fill="#FFB74D"/>
          <rect x="44.5" y="32" width="7" height="4" rx="1.5" fill="#EF9A9A"/>
        </g>
        <!-- 文稿：白纸 + 右上折角 + 行线 -->
        <rect x="36" y="73" width="22" height="16" rx="1.5" fill="#FFFFFF"/>
        <path d="M51 73 L58 80 L51 80 Z" fill="#CFD8DC"/>
        <path d="M39 78 L48 78 M39 82 L52 82 M39 86 L45 86" stroke="#90A4AE" stroke-width="1.6"/>
      `
    }
  },
  // 运维工程师：单边耳麦 + 胸前终端窗口
  ops: {
    label: '运维工程师',
    body(c) {
      return baseBody(c) + `
        <!-- 耳麦：右耳罩 + 弧形支架 + 话筒头 -->
        <circle cx="71" cy="46" r="5.5" fill="#455A64"/>
        <path d="M71 44 Q76 58 62 61" fill="none" stroke="#455A64" stroke-width="2.5"/>
        <circle cx="61" cy="62" r="2.8" fill="#455A64"/>
        <!-- 终端窗口：深色面板 + 红黄绿圆点 + 提示符 >_ -->
        <rect x="34" y="70" width="28" height="18" rx="3" fill="#263238"/>
        <circle cx="38" cy="74" r="1.3" fill="#EF5350"/>
        <circle cx="42" cy="74" r="1.3" fill="#FFCA28"/>
        <circle cx="46" cy="74" r="1.3" fill="#66BB6A"/>
        <path d="M38 80 L42 83.5 L38 87" fill="none" stroke="#80CBC4" stroke-width="2"/>
        <path d="M45 87 L52 87" stroke="#CFD8DC" stroke-width="2" stroke-linecap="round"/>
      `
    }
  },
  // 首席技术官：头顶皇冠 + 西装领带
  cto: {
    label: '首席技术官',
    body(c) {
      return baseBody(c) + `
        <!-- 皇冠：底座横条 + 三尖峰 + 尖顶圆珠 -->
        <path d="M31 22 L31 12 L40 18.5 L48 8 L56 18.5 L65 12 L65 22 Z" fill="${c}"/>
        <rect x="30" y="21" width="36" height="4" rx="2" fill="${c}"/>
        <circle cx="48" cy="6.5" r="2.2" fill="${c}"/>
        <!-- 西装领口两笔 + 金色领带（结 + 带身） -->
        <path d="M41 62 L48 70 L55 62" fill="none" stroke="#455A64" stroke-width="2.5"/>
        <path d="M48 66 L51.5 70.5 L48 75 L44.5 70.5 Z" fill="${c}"/>
        <path d="M48 75 L52 79 L48 89 L44 79 Z" fill="${c}"/>
      `
    }
  },
  // 架构师：斜背图筒 + 胸前建筑蓝图
  architect: {
    label: '架构师',
    body(c) {
      return baseBody(c) + `
        <!-- 图筒：斜背右肩的白色卷筒 + 岗位色端盖 -->
        <g transform="rotate(24 74 70)">
          <rect x="69.5" y="52" width="9" height="34" rx="4.5" fill="#ECEFF1"/>
          <ellipse cx="74" cy="53" rx="4.5" ry="2.2" fill="${c}"/>
        </g>
        <!-- 蓝图：浅蓝图纸 + 白色房子立面轮廓 + 左侧岗位色装订边 -->
        <rect x="33" y="69" width="27" height="19" rx="1.5" fill="#B3E5FC"/>
        <rect x="33" y="69" width="2.5" height="19" fill="${c}"/>
        <path d="M41 85 L41 78.5 L46.5 74 L52 78.5 L52 85 Z" fill="none" stroke="#FFFFFF" stroke-width="1.8"/>
      `
    }
  },
  // default：roleKey 未命中（含空串）时的通用队员形象——光头 + 呆毛，无岗位特征
  default: {
    label: '队员',
    body(c) {
      return baseBody(c) + `
        <!-- 呆毛：一根上翘短发 -->
        <path d="M46 23 Q45 14 54 12" fill="none" stroke="#78909C" stroke-width="3" stroke-linecap="round"/>
      `
    }
  }
}

// props 契约逐字：roleKey/agentName 为 String 默认 ''，size 为 Number 默认 48
const props = defineProps({
  // 岗位标识：命中 AVATARS 内置形象渲染对应 SVG，未命中（含空串）渲染 default 兜底形象
  roleKey: { type: String, default: '' },
  // agent 名：命中 lizhengkai_skill 时头顶叠加皇冠（判定复用 crownVisible）
  agentName: { type: String, default: '' },
  // 渲染边长（px）：viewBox 固定 0 0 96 96，按该值等比缩放
  size: { type: Number, default: 48 }
})

// 按 roleKey 找岗位配色；未命中时 role 为 undefined，用 DEFAULT_COLOR 兜底
const role = computed(() => AGENT_ROLES.find((r) => r.key === props.roleKey))
// 形象选择：命中内置 key 用岗位形象，否则 default 兜底
const figure = computed(() => AVATARS[props.roleKey] ?? AVATARS.default)
// SVG 片段：以岗位色为基调渲染（片段是组件内静态常量，v-html 注入安全）
const figureHtml = computed(() => figure.value.body(role.value?.color ?? DEFAULT_COLOR))
const avatarLabel = computed(() => `${figure.value.label}头像`)
// 皇冠显隐：与徽章逻辑共用 crownVisible 同一判定
const crown = computed(() => crownVisible(props.agentName))
</script>
