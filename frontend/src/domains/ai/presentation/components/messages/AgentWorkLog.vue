<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AiMessage } from '../../../domain/conversation'
import { agentWorkedLabel, hasCompletedAgentWork } from '../../../domain/agentWorkLog'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'

const props = defineProps<{ message: AiMessage }>()
const finished = computed(() => hasCompletedAgentWork(props.message))
const expanded = ref(false)
const errors = computed(() => props.message.agentSteps?.filter(step => step.status === 'failed' || (step.exitCode !== undefined && step.exitCode !== 0)).length ?? 0)
watch([() => props.message.id, finished], () => { expanded.value = false })
</script>

<template>
  <div class="agent-work-log" :class="{ 'is-finished': finished, 'is-expanded': expanded }">
    <button v-if="finished" class="agent-work-toggle" type="button" :aria-expanded="expanded" :title="expanded ? '收起任务执行过程' : '查看任务执行过程'" @click="expanded = !expanded">
      <UiIcon class="agent-work-icon" :class="{ 'is-error': errors > 0 }" :name="errors > 0 ? 'alert' : 'check'" size="13" />
      <span class="agent-work-label">{{ agentWorkedLabel(message) }}</span>
      <span v-if="message.agentSteps?.length" class="agent-work-count">{{ message.agentSteps.length }} 个步骤</span>
      <span v-if="errors" class="agent-work-errors">{{ errors }} 次异常</span>
      <UiIcon class="agent-work-chevron" :name="expanded ? 'chevron-down' : 'chevron-right'" size="13" />
    </button>
    <div v-if="!finished || expanded" class="agent-work-content"><slot /></div>
  </div>
</template>

<style scoped>
.agent-work-log { min-width: 0; }
.agent-work-log.is-finished { border: 1px solid var(--border-subtle, var(--chat-line)); border-radius: 8px; background: var(--bg-chrome, var(--chat-elevated)); overflow: hidden; }
.agent-work-toggle { display: flex; align-items: center; gap: 7px; width: 100%; min-width: 0; height: auto; min-height: 32px; padding: 6px 10px; border: 0; border-radius: 0; background: transparent; color: var(--chat-muted); font-size: var(--ai-font-ui); font-weight: var(--ai-weight-normal); line-height: var(--ai-leading-ui); text-align: left; cursor: pointer; }
.agent-work-icon { flex: none; color: var(--accent-text, var(--chat-accent)); }
.agent-work-icon.is-error { color: var(--danger, var(--chat-danger)); }
.agent-work-label { font-variant-numeric: tabular-nums; color: var(--chat-text); font-weight: var(--ai-weight-medium); }
.agent-work-chevron { flex: none; color: var(--chat-muted); }
.agent-work-toggle:hover:not(:disabled) { color: var(--chat-text); background: var(--bg-hover, var(--chat-hover)); }
.agent-work-toggle:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: -2px; border-radius: 6px; }
.agent-work-count { font-size: 11px; margin-left: auto; padding: 1px 6px; border-radius: 999px; background: var(--bg-track, var(--chat-hover)); color: var(--chat-muted); white-space: nowrap; line-height: var(--ai-leading-ui); }
.agent-work-errors { padding: 1px 6px; border-radius: 999px; background: var(--danger-soft, var(--chat-danger-soft)); color: var(--danger, var(--chat-danger)); font-size: 11px; white-space: nowrap; line-height: var(--ai-leading-ui); }
.agent-work-content { min-width: 0; }
.is-finished > .agent-work-content { padding: 8px 10px 10px; border-top: 1px solid var(--border-subtle, var(--chat-line)); background: var(--bg-canvas, var(--chat-surface)); }
</style>
