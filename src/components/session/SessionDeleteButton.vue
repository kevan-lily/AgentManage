<!--
  SessionDeleteButton：会话任务删除按钮（2026-12-23 会话任务删除入口）
  - 悬停显形的小垃圾桶图标按钮：默认透明不抢视线，进入所在任务项 hover 时显形（父级样式用
    :deep(.session-delete-btn) 联动）；触屏（hover: none）与键盘聚焦时常显，保证可发现可操作
  - 点击先阻止冒泡（任务项整行点击是打开会话详情），再走二次确认（默认取消）：
    autofocus=false 不自动聚焦确认按钮，取消、ESC、点遮罩关闭都不删除；确认按钮 danger 红色
  - 确认后调 client.session.remove({ sessionID }) 删除会话任务；成功 toast + emit('deleted', sessionId)
    交由父组件同步本地列表与详情抽屉，失败 toast 保留原列表
  - 执行中任务（running=true）只在确认文案里提示「建议等执行完成后再删除」，不阻止也不承诺中止行为
-->
<script setup>
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'
import { getOpencodeClient } from '../../api/client.js'

const props = defineProps({
  // 会话 ID（OpenCode session.id）
  sessionId: { type: String, required: true },
  // 会话标题：仅用于确认弹窗文案
  sessionTitle: { type: String, default: '' },
  // 是否执行中：仅影响确认文案提示
  running: { type: Boolean, default: false }
})

const emit = defineEmits(['deleted'])

// 删除中状态：按钮 loading + 禁用，防连点重复删除
const deleting = ref(false)

async function onDelete() {
  if (deleting.value || !props.sessionId) return
  const label = props.sessionTitle || '未命名会话'
  const runningHint = props.running ? '该任务正在执行中，建议等执行完成后再删除。' : ''
  try {
    // 二次确认默认取消：autofocus=false 不自动聚焦确认按钮，ESC/点遮罩关闭均不删除
    await ElMessageBox.confirm(
      `确定删除会话任务「${label}」？删除后不可恢复。${runningHint}`,
      '删除会话任务',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonType: 'danger',
        type: 'warning',
        autofocus: false
      }
    )
  } catch {
    // 取消 / 关闭 / ESC：默认取消，不执行删除
    return
  }
  deleting.value = true
  try {
    const client = await getOpencodeClient()
    await client.session.remove({ sessionID: props.sessionId })
    ElMessage.success('会话任务已删除')
    emit('deleted', props.sessionId)
  } catch (e) {
    ElMessage.error('删除失败: ' + (e?.message || String(e)))
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <el-button
    class="session-delete-btn"
    type="danger"
    text
    circle
    size="small"
    :icon="Delete"
    :loading="deleting"
    :disabled="deleting"
    :title="running ? '删除任务（执行中）' : '删除任务'"
    aria-label="删除会话任务"
    @click.stop="onDelete"
  />
</template>

<style scoped>
/* 默认透明隐藏（仍占位，hover 显形不挤动行内其他元素）；具体显形由父级 hover 规则联动 */
.session-delete-btn {
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.15s ease;
}

/* 键盘聚焦时可见：不依赖鼠标悬停 */
.session-delete-btn:focus-visible {
  opacity: 1;
}

/* 触屏无 hover 能力：常显，避免按钮无法触达 */
@media (hover: none) {
  .session-delete-btn {
    opacity: 1;
  }
}
</style>
