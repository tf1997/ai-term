import type { AiProviderConfig, AiReasoningEffort } from './provider'

export const reasoningEffortOptions: { value: AiReasoningEffort; label: string }[] = [
  { value: 'default', label: '服务默认' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '极高' }
]

export function normalizeReasoningEffort(value: unknown): AiReasoningEffort {
  return reasoningEffortOptions.find(option => option.value === value)?.value ?? 'default'
}

export function sessionReasoningConfig(config: AiProviderConfig, override?: AiReasoningEffort | null): AiProviderConfig {
  return { ...config, reasoningEffort: normalizeReasoningEffort(override ?? config.reasoningEffort) }
}

export function reasoningEffortLabel(value: unknown): string {
  return reasoningEffortOptions.find(option => option.value === normalizeReasoningEffort(value))!.label
}
