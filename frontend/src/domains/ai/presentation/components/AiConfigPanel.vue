<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { AiProviderConfig } from '../../domain/provider'
import { parseAiTimeoutSeconds } from '../../domain/aiTimeout'
import { normalizeReasoningEffort, reasoningEffortOptions } from '../../domain/reasoningEffort'
import UiSelect from '../../../../shared/ui/UiSelect.vue'

const props = defineProps<{
  config: AiProviderConfig
  editorMode: 'create' | 'edit'
}>()

const emit = defineEmits<{
  save: [config: AiProviderConfig, apiKey: string]
}>()

const draft = reactive<AiProviderConfig>({ ...props.config, timeoutSeconds: props.config.timeoutSeconds ?? 0, reasoningEffort: normalizeReasoningEffort(props.config.reasoningEffort) })
const saved = ref(false)
const validationError = ref('')

watch(
  () => props.config,
  (config) => {
    Object.assign(draft, config, { timeoutSeconds: config.timeoutSeconds ?? 0, reasoningEffort: normalizeReasoningEffort(config.reasoningEffort) })
    saved.value = false
    validationError.value = ''
  }
)

function save() {
  let timeoutSeconds: number
  try {
    timeoutSeconds = parseAiTimeoutSeconds(draft.timeoutSeconds)
  } catch (error) {
    validationError.value = error instanceof Error ? error.message : String(error)
    saved.value = false
    return
  }
  validationError.value = ''
  draft.timeoutSeconds = timeoutSeconds
  const id = draft.id.trim() || 'default'
  const apiKey = draft.apiKey?.trim() ?? ''
  const apiKeyRef = apiKey ? `ai-provider:${id}` : draft.apiKeyRef
  emit('save', {
    ...draft,
    id,
    provider: 'open-ai-compatible',
    apiKey,
    apiKeyRef,
    contextPolicy: 'selected-output-only'
  }, apiKey)
  saved.value = true
}

</script>

<template>
  <section class="ai-config" aria-label="AI configuration">
    <div class="config-top">
      <strong>OpenAI 兼容接口</strong>
      <span class="badge" :class="{ ok: draft.baseUrl && draft.model }">
        {{ draft.baseUrl && draft.model ? '已配置' : '待配置' }}
      </span>
    </div>
    <div class="config-grid">
      <label class="wide">
        <span>配置 ID</span>
        <input v-model="draft.id" :disabled="editorMode === 'edit'" placeholder="company-gpt4" />
      </label>
      <label>
        <span>Model</span>
        <input v-model="draft.model" placeholder="gpt-4.1-mini" />
      </label>
      <label>
        <span>API Key</span>
        <input v-model="draft.apiKey" type="password" placeholder="保存在本机" />
      </label>
      <label class="wide">
        <span>Base URL（API 根路径，不是网页登录页）</span>
        <input v-model="draft.baseUrl" placeholder="https://ai-gateway.company.com/v1 或完整 /chat/completions" />
      </label>
      <div class="wide config-field">
        <span>默认推理强度</span>
        <UiSelect :model-value="draft.reasoningEffort" :options="reasoningEffortOptions" aria-label="默认推理强度"
          @update:model-value="draft.reasoningEffort = normalizeReasoningEffort($event); saved = false" />
        <small class="ai-config-hint">
          会话未单独选择时使用此默认值，可在对话或 Agent 输入栏覆盖。仅适用于支持 reasoning_effort 的模型服务；不支持时请选择服务默认。极高强度可能增加耗时与费用。
        </small>
      </div>
      <label class="wide">
        <span>请求超时（秒）</span>
        <input
          v-model.number="draft.timeoutSeconds"
          type="number"
          min="0"
          max="4294967295"
          step="1"
          placeholder="0（不超时）"
          aria-describedby="ai-request-timeout-hint"
          :aria-invalid="Boolean(validationError)"
          @input="validationError = ''; saved = false"
        />
        <small id="ai-request-timeout-hint" class="ai-config-hint">
          默认 0，不限制等待时间。设为正整数后，流式回复按等待首个或后续数据的空闲时间计时，持续输出不会被总时长截断；非流式请求按总耗时计时。模型服务或代理仍可能自行超时。
        </small>
      </label>
      <label class="wide">
        <span>System Prompt</span>
        <textarea v-model="draft.systemPrompt" rows="3" />
      </label>
    </div>
    <p v-if="validationError" class="ai-config-validation-error" role="alert">{{ validationError }}</p>
    <div class="config-footer">
      <span>{{ saved ? '已保存在本机' : 'API Key 将保存在本机' }}</span>
      <button class="primary" @click="save">保存配置</button>
    </div>
  </section>
</template>

<style scoped>
.ai-config {
  display: grid;
  gap: 12px;
  padding: 14px 16px 16px;
  overflow: auto;
  font-size: var(--ai-font-body);
  line-height: var(--ai-leading-body);
}

.ai-config .config-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ai-config .config-top strong {
  color: var(--text-primary);
  font-size: var(--font-md);
  font-weight: 600;
}

.ai-config .badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-track);
  color: var(--text-secondary);
  font-size: var(--font-xs);
  line-height: 1;
}

.ai-config .badge.ok {
  border-color: color-mix(in srgb, var(--accent) 28%, transparent);
  background: var(--accent-soft);
  color: var(--accent-text);
}

.ai-config .config-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}

.ai-config .config-grid label,
.ai-config .config-field {
  min-width: 0;
  display: grid;
  gap: 6px;
}

.ai-config .config-grid .wide {
  grid-column: 1 / -1;
}

.ai-config .config-grid label > span,
.ai-config .config-field > span {
  color: var(--text-secondary);
  font-size: var(--font-sm);
  line-height: var(--ai-leading-ui);
}

.ai-config .config-grid input,
.ai-config .config-grid textarea {
  width: 100%;
  font-family: var(--font-sans);
  font-size: var(--font-md);
  line-height: 1.5;
}

.ai-config .config-grid input {
  height: var(--control-h);
}

.ai-config-hint {
  color: var(--text-muted);
  font-size: var(--font-xs);
  line-height: 1.5;
}

.ai-config-validation-error {
  margin: 0;
  color: var(--danger);
  font-size: var(--font-sm);
  line-height: var(--ai-leading-ui);
}

.ai-config .config-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: var(--font-xs);
}

.ai-config .config-footer button {
  font-size: var(--font-sm);
}
</style>
