<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { AiMessage } from '../../../domain/conversation'
import { hasCompletedAgentWork } from '../../../domain/agentWorkLog'
import { formatMessageUsageLabel, formatMessageUsageTitle, formatTokenCount } from '../../../domain/tokenUsage'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'
import { useCopyFeedback } from './useCopyFeedback'

const props = defineProps<{
  message: AiMessage
  source: string
  duration: string
}>()

const { copyFeedback, copyText } = useCopyFeedback()

const usageOpen = ref(false)
const usageButton = ref<HTMLButtonElement | null>(null)
const usagePopover = ref<HTMLElement | null>(null)

function toggleUsage() {
  usageOpen.value = !usageOpen.value
  if (usageOpen.value) void nextTick(() => usagePopover.value?.focus())
}

function closeUsage(focusButton = false) {
  if (!usageOpen.value) return
  usageOpen.value = false
  if (focusButton) void nextTick(() => usageButton.value?.focus())
}

function handleDocumentPointerDown(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Node)) return
  if (usageButton.value?.contains(target) || usagePopover.value?.contains(target)) return
  closeUsage()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeUsage(true)
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<template>
  <article class="chat-turn" :class="message.role === 'user' ? 'chat-turn-user' : 'chat-turn-assistant'" :data-message-id="message.id">
    <header v-if="message.role === 'assistant'" class="chat-turn-head">
      <div class="chat-turn-labels">
        <span class="chat-identity"><UiIcon name="ai" size="15" /><strong>{{ message.mode === 'agent' ? 'Agent' : 'AI' }}</strong></span>
        <span v-if="message.agentFullAccess" class="chat-full-access-badge" title="本次任务使用完全权限，不逐条拦截终端命令、文件读写和独立 SSH 任务；仅建议用于测试服务器"><UiIcon name="alert" size="12" />完全权限</span>
      </div>
      <span class="chat-source" :title="`生成上下文：${source}`">来源 · {{ source }}</span>
      <div class="chat-turn-actions">
        <span v-if="duration && !message.streaming && !hasCompletedAgentWork(message)" class="chat-duration" :title="message.mode === 'agent' ? '任务总耗时，包含执行命令与等待确认' : '回答耗时'">耗时 {{ duration }}</span>
        <button
          v-if="message.usage"
          ref="usageButton"
          class="chat-icon chat-usage"
          type="button"
          :title="formatMessageUsageTitle(message.usage)"
          :aria-label="`Token 用量 ${formatMessageUsageLabel(message.usage)}`"
          :aria-expanded="usageOpen"
          aria-haspopup="dialog"
          @click="toggleUsage"
        >
          <UiIcon name="info" size="14" />
        </button>
        <div v-if="usageOpen && message.usage" ref="usagePopover" class="chat-usage-popover" role="dialog" aria-label="Token 用量详情" tabindex="-1">
          <div class="chat-usage-popover-head">
            <strong>Token 用量</strong>
            <button class="chat-usage-close" type="button" aria-label="关闭 Token 用量详情" title="关闭" @click="closeUsage(true)"><UiIcon name="close" size="13" /></button>
          </div>
          <dl class="chat-usage-list">
            <template v-if="message.usage.inputTokens !== undefined">
              <dt>输入</dt><dd>{{ formatTokenCount(message.usage.inputTokens) }}</dd>
            </template>
            <template v-if="message.usage.cachedInputTokens !== undefined">
              <dt>缓存命中</dt><dd>{{ formatTokenCount(message.usage.cachedInputTokens) }}</dd>
            </template>
            <template v-if="message.usage.outputTokens !== undefined">
              <dt>输出</dt><dd>{{ formatTokenCount(message.usage.outputTokens) }}</dd>
            </template>
            <template v-if="message.usage.reasoningTokens !== undefined">
              <dt>推理</dt><dd>{{ formatTokenCount(message.usage.reasoningTokens) }}</dd>
            </template>
            <template v-if="message.usage.totalTokens !== undefined">
              <dt>合计</dt><dd>{{ formatTokenCount(message.usage.totalTokens) }}</dd>
            </template>
            <dt>模型请求</dt><dd>{{ message.usage.requests }} 次</dd>
          </dl>
          <p class="chat-usage-note">仅统计模型服务返回用量的请求</p>
        </div>
        <span v-if="copyFeedback" class="chat-copy-feedback" role="status">{{ copyFeedback }}</span>
        <button v-if="message.text && !message.error && !message.streaming" class="chat-icon chat-copy" type="button" :title="copyFeedback || '复制回复'" :aria-label="copyFeedback || '复制回复'" @click="copyText(props.message.text)">
          <UiIcon name="copy" size="14" />
        </button>
      </div>
    </header>
    <div class="chat-turn-body"><slot /></div>
  </article>
</template>

<style scoped>
.chat-turn { min-width: 0; width: 100%; margin: 0; padding: 0; border: 0; background: transparent; overflow-anchor: none; }
.chat-turn-user { align-self: flex-end; width: fit-content; max-width: 88%; border-radius: 12px 12px 4px 12px; background: var(--bg-track, var(--chat-user)); padding: 8px 12px; }
.chat-turn-head { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'labels source actions'; align-items: center; column-gap: 8px; min-height: 28px; margin-bottom: 6px; min-width: 0; }
.chat-turn-labels { grid-area: labels; display: flex; align-items: center; flex-wrap: nowrap; gap: 4px 7px; min-width: 0; }
.chat-turn-actions { grid-area: actions; display: flex; align-items: center; gap: 4px; min-width: 0; }
.chat-copy-feedback { color: var(--chat-muted); font-size: var(--ai-font-ui); flex: none; line-height: var(--ai-leading-ui); }
.chat-identity { display: inline-flex; align-items: center; gap: 5px; color: var(--chat-text); font-size: var(--ai-font-ui); flex: none; line-height: var(--ai-leading-ui); }
.chat-identity strong { font-weight: 600; }
.chat-identity .ui-icon { color: var(--accent, var(--chat-accent)); }
.chat-full-access-badge { display: inline-flex; align-items: center; gap: 4px; min-width: 0; color: var(--chat-warning, var(--warning)); font-size: var(--ai-font-caption); line-height: var(--ai-leading-ui); white-space: nowrap; }
.chat-full-access-badge .ui-icon { flex: none; }
.chat-source { grid-area: source; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px; background: var(--bg-track, var(--chat-hover)); color: var(--chat-muted); font-size: 11px; line-height: 18px; }
.chat-duration { flex: none; color: var(--chat-muted); font-size: 11px; font-variant-numeric: tabular-nums; line-height: var(--ai-leading-ui); }
.chat-copy { opacity: 0; }
.chat-turn:hover .chat-copy, .chat-turn:focus-within .chat-copy { opacity: 1; }
.chat-turn-body { display: grid; min-width: 0; gap: 10px; overflow-wrap: anywhere; font-size: var(--ai-font-body); line-height: var(--ai-leading-body); }
.chat-icon { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; flex: none; border: 0; border-radius: 5px; background: transparent; color: var(--chat-muted); }
.chat-icon:hover { background: var(--chat-hover); color: var(--chat-text); }
.chat-icon:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: 1px; }
.chat-usage-popover { position: absolute; top: 35px; right: 0; z-index: 5; width: min(260px, calc(100cqw - 32px)); max-width: calc(100vw - 24px); box-sizing: border-box; padding: 8px var(--ai-card-inset); border: 1px solid var(--chat-line); border-radius: var(--ai-card-radius); background: var(--chat-surface); color: var(--chat-text); box-shadow: 0 8px 24px #0000001f; outline: none; }
.chat-usage-popover-head strong { font-size: var(--ai-font-body); font-weight: var(--ai-weight-medium); line-height: var(--ai-leading-body); }
.chat-usage-popover-head { display: flex; align-items: center; justify-content: space-between; gap: var(--ai-card-gap); padding-bottom: 8px; border-bottom: 1px solid var(--chat-line); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.chat-usage-close { display: inline-grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--chat-muted); cursor: pointer; }
.chat-usage-close:hover { background: var(--chat-hover); color: var(--chat-text); }
.chat-usage-close:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: 1px; }
.chat-usage-list { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 16px; min-width: 0; margin: 9px 0 0; font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.chat-usage-list dt { min-width: 0; color: var(--chat-muted); overflow-wrap: anywhere; }
.chat-usage-list dd { margin: 0; color: var(--chat-text); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.chat-usage-note { margin: 9px 0 0; color: var(--chat-muted); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
@media (hover: none) { .chat-copy { opacity: 1; } }
</style>
