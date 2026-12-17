<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { AiProviderConfig, AiReasoningEffort } from '../../../domain/provider'
import { reasoningEffortLabel } from '../../../domain/reasoningEffort'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'

const props = defineProps<{
  config: AiProviderConfig
  configs: AiProviderConfig[]
  selectedConfigId: string
  sessionReasoningEffort?: AiReasoningEffort | null
  disabled?: boolean
}>()

const emit = defineEmits<{
  selectConfig: [configId: string]
  setReasoningEffort: [reasoningEffort: AiReasoningEffort | null]
}>()

const picker = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const popover = ref<HTMLElement>()
const open = ref(false)
const modelsOpen = ref(false)
const popoverStyle = ref<Record<string, string>>({})
const pendingEffortIndex = ref<number | null>(null)
const effortStops: Array<{ value: AiReasoningEffort | 'inherit'; label: string }> = [
  { value: 'inherit', label: '配置' },
  { value: 'default', label: '默认' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '极高' }
]

const selectedEffortIndex = computed(() => Math.max(0, effortStops.findIndex(stop =>
  stop.value === (props.sessionReasoningEffort ?? 'inherit')
)))
const displayedEffortIndex = computed(() => pendingEffortIndex.value ?? selectedEffortIndex.value)
const selectedEffort = computed(() => {
  if (pendingEffortIndex.value == null && props.sessionReasoningEffort == null) {
    return `跟随配置 · ${reasoningEffortLabel(props.config.reasoningEffort)}`
  }
  const choice = effortStops[displayedEffortIndex.value]?.value ?? 'inherit'
  return choice === 'inherit' ? `跟随配置 · ${reasoningEffortLabel(props.config.reasoningEffort)}` : reasoningEffortLabel(choice)
})
const modelLabel = computed(() => props.config.model.trim() || props.config.id)
const triggerTitle = computed(() => `模型：${modelLabel.value} · 推理强度：${selectedEffort.value}`)
const modelOptions = computed(() => props.configs.length ? props.configs : [props.config])
const sliderProgress = computed(() => `${displayedEffortIndex.value / (effortStops.length - 1) * 100}%`)

function toggle() {
  if (props.disabled) return
  open.value = !open.value
  if (!open.value) {
    modelsOpen.value = false
    return
  }
  void nextTick(() => positionPopover())
}

function positionPopover() {
  const anchor = trigger.value
  const root = picker.value
  const panel = root?.closest('.assistant-panel')
  const menu = popover.value
  if (!anchor || !root || !menu) return
  const anchorBounds = anchor.getBoundingClientRect()
  const rootBounds = root.getBoundingClientRect()
  const panelBounds = panel?.getBoundingClientRect()
  const menuWidth = menu.getBoundingClientRect().width
  const leftBound = (panelBounds?.left ?? 0) + 12
  const rightBound = (panelBounds?.right ?? window.innerWidth) - menuWidth - 12
  const centered = (anchorBounds.left + anchorBounds.right - menuWidth) / 2
  const left = Math.max(leftBound, Math.min(centered, Math.max(leftBound, rightBound)))
  popoverStyle.value = { left: `${left - rootBounds.left}px` }
}

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  modelsOpen.value = false
  if (restoreFocus) trigger.value?.focus()
}

function selectEffort(index: number) {
  if (!effortStops[index]) return
  pendingEffortIndex.value = index
}

function commitEffort() {
  if (pendingEffortIndex.value == null) return
  const choice = effortStops[pendingEffortIndex.value]?.value
  pendingEffortIndex.value = null
  if (choice === undefined) return
  emit('setReasoningEffort', choice === 'inherit' ? null : choice)
}

function selectModel(configId: string) {
  emit('selectConfig', configId)
  modelsOpen.value = false
}

function onPointerDown(event: PointerEvent) {
  if (event.target instanceof Node && !picker.value?.contains(event.target)) close()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }
}

watch(() => [props.disabled, props.sessionReasoningEffort, props.config.reasoningEffort], ([disabled]) => {
  pendingEffortIndex.value = null
  if (disabled) close()
})
onMounted(() => document.addEventListener('pointerdown', onPointerDown, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true))
</script>

<template>
  <div ref="picker" class="ai-model-picker" @keydown="onKeydown">
    <button ref="trigger" class="ai-model-picker-trigger" type="button" :disabled="disabled"
      :title="triggerTitle" aria-label="选择模型与推理强度" aria-haspopup="dialog" :aria-expanded="open" @click="toggle">
      <span>{{ modelLabel }}</span>
      <UiIcon name="chevron-down" size="12" />
    </button>
    <section v-if="open" ref="popover" class="ai-model-picker-popover" :style="popoverStyle" role="dialog" aria-label="模型与推理强度">
      <div class="ai-model-picker-heading">{{ selectedEffort }}</div>
      <button type="button" class="ai-model-picker-model" :aria-expanded="modelsOpen" @click="modelsOpen = !modelsOpen">
        <span>{{ modelLabel }} · {{ selectedConfigId }}</span>
        <UiIcon name="chevron-right" size="14" />
      </button>
      <div v-if="modelsOpen" class="ai-model-picker-model-list" role="listbox" aria-label="选择模型">
        <button v-for="option in modelOptions" :key="option.id" type="button" role="option"
          :data-value="option.id" :aria-selected="option.id === selectedConfigId"
          class="ai-model-picker-model-option" @click="selectModel(option.id)">
          <span>{{ option.model.trim() || option.id }}<small>{{ option.id }}</small></span>
          <UiIcon v-if="option.id === selectedConfigId" name="check" size="15" />
        </button>
      </div>
      <div class="ai-model-picker-slider">
        <div class="ai-model-picker-track" :style="{ '--reasoning-progress': sliderProgress }">
          <span v-for="(stop, index) in effortStops" :key="stop.value" class="ai-model-picker-stop"
            :class="{ active: index <= selectedEffortIndex, hidden: index === selectedEffortIndex }"
            :style="{ left: `calc(17px + (100% - 34px) * ${index / (effortStops.length - 1)})` }" aria-hidden="true" />
          <input class="ai-model-picker-range" type="range" min="0" :max="effortStops.length - 1" step="1"
            :value="displayedEffortIndex" :disabled="disabled" aria-label="推理强度"
            :aria-valuetext="selectedEffort" @input="selectEffort(Number(($event.target as HTMLInputElement).value))" @change="commitEffort" />
        </div>
        <div class="ai-model-picker-range-labels" aria-hidden="true">
          <span v-for="stop in effortStops" :key="stop.value">{{ stop.label }}</span>
        </div>
      </div>
      <p class="ai-model-picker-hint">推理强度按会话保存；服务默认不额外发送强度参数。</p>
    </section>
  </div>
</template>

<style scoped>
.ai-model-picker { position: relative; flex: 0 1 auto; min-width: 0; max-width: 180px; margin-right: auto; }
.ai-model-picker-trigger { display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; min-width: 0; height: var(--composer-control-size, 30px); padding: 0 7px; border: 0; border-radius: var(--composer-control-radius, 6px); background: transparent; color: var(--chat-muted, var(--text-secondary)); font: inherit; font-size: var(--ai-font-ui); cursor: pointer; }
.ai-model-picker-trigger > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-model-picker-trigger .ui-icon { flex: none; }
.ai-model-picker-trigger:hover:not(:disabled), .ai-model-picker-trigger[aria-expanded="true"] { background: var(--chat-hover, var(--bg-hover)); color: var(--chat-text, var(--text-primary)); }
.ai-model-picker-trigger:disabled { color: var(--chat-disabled, var(--text-muted)); cursor: default; }
.ai-model-picker-trigger:focus-visible, .ai-model-picker-range:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: 2px; }
.ai-model-picker-popover { position: absolute; z-index: 30; bottom: calc(100% + 8px); left: 0; width: min(300px, calc(100cqw - 24px)); padding: 16px; border: 1px solid var(--chat-line, var(--border-default)); border-radius: var(--radius-lg); background: var(--chat-surface, var(--bg-elevated)); color: var(--chat-text, var(--text-primary)); box-shadow: var(--shadow-popover); box-sizing: border-box; text-align: center; }
.ai-model-picker-heading { min-height: 27px; color: var(--text-primary); font-size: 18px; font-weight: 500; line-height: 27px; }
.ai-model-picker-model { display: inline-flex; align-items: center; justify-content: center; gap: 4px; max-width: 100%; min-height: 28px; padding: 0 4px; border: 0; background: transparent; color: var(--text-secondary); font: inherit; font-size: var(--font-md); cursor: pointer; }
.ai-model-picker-model > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-model-picker-model:hover { color: var(--text-primary); }
.ai-model-picker-model .ui-icon { flex: none; }
.ai-model-picker-model-list { display: grid; gap: 4px; max-height: 180px; overflow: auto; margin: 8px 0 0; padding: 4px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-panel); text-align: left; }
.ai-model-picker-model-option { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; min-height: 38px; padding: 5px 8px; border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--text-primary); text-align: left; cursor: pointer; }
.ai-model-picker-model-option:hover, .ai-model-picker-model-option[aria-selected="true"] { background: var(--bg-active); }
.ai-model-picker-model-option > span { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; font-size: var(--font-sm); }
.ai-model-picker-model-option small { color: var(--text-muted); font-size: var(--font-xs); }
.ai-model-picker-model-option .ui-icon { flex: none; color: var(--text-secondary); }
.ai-model-picker-slider { margin-top: 14px; }
.ai-model-picker-track { position: relative; height: 34px; border-radius: 999px; background-color: var(--bg-track); background-image: linear-gradient(to right, var(--accent-btn-bg) 0, var(--accent-btn-bg) var(--reasoning-progress), var(--bg-track) var(--reasoning-progress), var(--bg-track) 100%); background-repeat: no-repeat; background-position: center; background-size: calc(100% - 34px) 100%; }
.ai-model-picker-range { position: absolute; top: 0; left: 17px; width: calc(100% - 34px); height: 100%; margin: 0; appearance: none; background: transparent; cursor: pointer; }
.ai-model-picker-range::-webkit-slider-runnable-track { height: 34px; background: transparent; }
.ai-model-picker-range::-moz-range-track { height: 34px; background: transparent; }
.ai-model-picker-range::-webkit-slider-thumb { width: 34px; height: 34px; margin-top: 0; appearance: none; border: 3px solid var(--accent-btn-bg); border-radius: 50%; background: var(--bg-elevated); box-shadow: 0 1px 4px rgb(0 0 0 / 18%); }
.ai-model-picker-range::-moz-range-thumb { width: 28px; height: 28px; border: 3px solid var(--accent-btn-bg); border-radius: 50%; background: var(--bg-elevated); box-shadow: 0 1px 4px rgb(0 0 0 / 18%); }
.ai-model-picker-range:disabled { cursor: default; }
.ai-model-picker-stop { position: absolute; z-index: 1; top: 50%; width: 7px; height: 7px; border-radius: 50%; background: var(--text-muted); opacity: 0.55; pointer-events: none; transform: translate(-50%, -50%); }
.ai-model-picker-stop.active { background: var(--text-on-accent, #ffffff); }
.ai-model-picker-stop.hidden { opacity: 0; }
.ai-model-picker-range-labels { display: flex; justify-content: space-between; gap: 4px; margin: 7px 17px 0; color: var(--text-muted); font-size: 11px; line-height: 16px; }
.ai-model-picker-hint { margin: 10px 0 0; color: var(--text-muted); font-size: var(--font-xs); line-height: 1.5; text-align: left; }
@container assistant-panel (max-width: 400px) { .ai-model-picker { max-width: none; flex: 1 1 auto; } .ai-model-picker-popover { width: min(280px, calc(100cqw - 24px)); } }
</style>
