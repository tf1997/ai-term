<script setup lang="ts">
import { computed } from 'vue'
import { parseMessageParts, renderMarkdown } from '../../../../../shared/content/aiMarkdown'
import type { MessagePart } from '../../../../../shared/content/aiMarkdown'
import { codeBlockLabel, normalizeCodeLanguage, shellCommandFromCodeBlock } from '../../../../../shared/shell/shellCommand'
import { scriptRiskStatusForContent } from '../../../../../shared/security/scriptRisk'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'
import AiCodeBlock from './AiCodeBlock.vue'

const props = withDefaults(defineProps<{
  content: string
  interactiveCommands?: boolean
}>(), { interactiveCommands: false })

const emit = defineEmits<{ executeCommand: [command: string] }>()
const parts = computed(() => parseMessageParts(props.content).map((part) => {
  if (part.type !== 'code') return { ...part, command: '', label: '', risk: null, plainResult: false }
  const command = shellCommandFromCodeBlock(part.language, part.content)
  const plainResult = isPlainTextResult(part, command)
  return {
    ...part,
    command,
    label: plainResult ? resultLabel(part) : displayCodeLabel(part, command),
    risk: command ? scriptRiskStatusForContent(command) : null,
    plainResult
  }
}))

function displayCodeLabel(part: MessagePart, command: string) {
  if (part.type !== 'code') return 'text'
  if (!command) return codeBlockLabel(part.language, part.content)
  const normalized = normalizeCodeLanguage(part.language)
  if (!normalized || normalized === 'shell' || normalized === 'bash' || normalized === 'sh') return inferCommandShellLabel(command)
  return codeBlockLabel(part.language, part.content)
}

function isPlainTextResult(part: MessagePart, command: string) {
  if (part.type !== 'code' || command) return false
  const language = normalizeCodeLanguage(part.language)
  const content = part.content.trim()
  if (!content || (language && !['text', 'plain', 'plaintext', 'txt'].includes(language))) return false
  return codeBlockLabel(part.language, part.content) === 'text' && content.length <= 220 && content.split('\n').filter((line) => line.trim()).length <= 5
}

function resultLabel(part: MessagePart) {
  const firstLine = part.type === 'code' ? part.content.trim().split('\n')[0]?.trim() ?? '' : ''
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(firstLine) ? 'IPv4 地址' : '结果'
}

function inferCommandShellLabel(command: string) {
  const trimmed = command.trim()
  if (/^(?:powershell|pwsh)\b/i.test(trimmed) || /\b(?:Get|Set|New|Remove|Clear|Format|Select|Where)-[A-Za-z]+\b/.test(trimmed)) return 'powershell'
  if (/^(?:wmic|ipconfig|netsh|tasklist|taskkill|reg|sc|dir|copy|del|type|xcopy|robocopy)\b/i.test(trimmed)) return 'cmd'
  return 'shell'
}
</script>

<template>
  <div class="chat-markdown">
    <template v-for="(part, index) in parts" :key="index">
      <div v-if="part.type === 'text' && part.content.trim()" class="markdown-content" v-html="renderMarkdown(part.content)" />
      <AiCodeBlock v-else-if="part.type === 'code'" :content="part.content" :label="part.label" :kind="part.command ? 'command' : part.plainResult ? 'output' : 'code'">
        <template #meta>
          <span v-if="part.risk" class="chat-code-risk" :class="`is-${part.risk.level}`" :title="part.risk.message">
            <UiIcon name="shield" size="12" />{{ part.risk.label }}
          </span>
        </template>
        <template #actions>
          <button v-if="interactiveCommands && part.command" class="chat-code-run" type="button" title="发送到终端执行" @click="emit('executeCommand', part.command.trim())"><UiIcon name="play" size="12" />执行</button>
        </template>
        <template #preview-actions="{ close }">
          <button v-if="interactiveCommands && part.command" class="chat-code-run" type="button" title="发送到终端执行" @click="close(); emit('executeCommand', part.command.trim())"><UiIcon name="play" size="12" />执行</button>
        </template>
      </AiCodeBlock>
    </template>
  </div>
</template>

<style scoped>
.chat-markdown { display: grid; gap: var(--ai-card-gap); min-width: 0; width: 100%; color: var(--chat-text, var(--workbench-text)); }
.chat-markdown > .markdown-content { min-width: 0; margin: 0; font-size: var(--ai-font-body); line-height: var(--ai-leading-body); overflow-wrap: anywhere; }
.chat-markdown :deep(.markdown-content > :first-child) { margin-top: 0; }
.chat-markdown :deep(.markdown-content > :last-child) { margin-bottom: 0; }
/* Let the table size its columns; only its wrapper owns horizontal scrolling. */
.chat-markdown :deep(.markdown-table-wrap) { overflow-x: auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--chat-muted, #8d98a5) 58%, transparent) transparent; }
.chat-markdown :deep(.markdown-table) { width: 100%; table-layout: auto; }
.chat-markdown :deep(.markdown-table th),
.chat-markdown :deep(.markdown-table td) { min-width: 5em; word-break: normal; }
.chat-markdown :deep(.markdown-table th),
.chat-markdown :deep(.markdown-table th code) { white-space: nowrap; }
.chat-markdown :deep(.markdown-table-wrap::-webkit-scrollbar) { width: 10px; height: 10px; }
.chat-markdown :deep(.markdown-table-wrap::-webkit-scrollbar-track) { background: transparent; }
.chat-markdown :deep(.markdown-table-wrap::-webkit-scrollbar-thumb) { min-height: 32px; border: 3px solid transparent; border-radius: 999px; background: color-mix(in srgb, var(--chat-muted, #8d98a5) 58%, transparent); background-clip: padding-box; }
.chat-markdown :deep(.markdown-table-wrap::-webkit-scrollbar-thumb:hover) { background: color-mix(in srgb, var(--chat-text, #22272d) 42%, transparent); background-clip: padding-box; }
.chat-markdown :deep(.markdown-table-wrap::-webkit-scrollbar-corner) { background: transparent; }
.chat-markdown :deep(.markdown-content h1) { font-size: var(--ai-font-heading); font-weight: var(--ai-weight-strong); line-height: var(--ai-leading-heading); }
.chat-markdown :deep(.markdown-content h2),
.chat-markdown :deep(.markdown-content h3),
.chat-markdown :deep(.markdown-content h4),
.chat-markdown :deep(.markdown-content h5),
.chat-markdown :deep(.markdown-content h6) { font-size: var(--ai-font-body); font-weight: var(--ai-weight-strong); line-height: var(--ai-leading-body); }
.chat-markdown :deep(.markdown-content strong) { font-weight: var(--ai-weight-strong); }
.chat-markdown :deep(.markdown-content code) { font-size: var(--ai-font-ui); }
.chat-markdown :deep(.markdown-code-block pre) { font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.chat-markdown :deep(.markdown-code-block .code-head > span) { font-size: var(--ai-font-ui); font-weight: var(--ai-weight-medium); line-height: var(--ai-leading-ui); }
.chat-code-risk { display: inline-flex; align-items: center; gap: 3px; height: 18px; color: var(--chat-muted, var(--workbench-muted)); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); white-space: nowrap; }
.chat-code-risk .ui-icon { display: block; width: 12px; height: 12px; flex: 0 0 12px; }
.chat-code-risk.is-medium { color: var(--chat-warning, #996015); }
.chat-code-risk.is-high { color: var(--chat-danger, #c24150); }
.chat-code-run { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; min-height: 28px; padding: 0 9px; margin-left: 4px; background: var(--accent-tint-bg); color: var(--accent-tint-text); border: 1px solid var(--accent-tint-border); border-radius: 6px; cursor: pointer; font-size: var(--ai-font-ui); font-weight: 400; line-height: var(--ai-leading-ui); box-shadow: none; }
.chat-code-run:hover:not(:disabled) { border-color: var(--border-strong); background: var(--accent-tint-hover); color: var(--text-primary); box-shadow: none; }
.chat-code-run:active:not(:disabled) { border-color: var(--border-strong); background: var(--accent-tint-active); box-shadow: none; }
.chat-code-run:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: 2px; }
</style>
