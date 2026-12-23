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
const modelTrigger = ref<HTMLButtonElement>()
const open = ref(false)
const modelsOpen = ref(false)
const popoverStyle = ref<Record<string, string>>({})
const pendingEffortIndex = ref<number | null>(null)
const effortStops: Array<{ value: AiReasoningEffort; label: string }> = [
  { value: 'default', label: '默认' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '极高' }
]

const activeEffort = computed(() => props.sessionReasoningEffort ?? props.config.reasoningEffort)
const selectedEffortIndex = computed(() => Math.max(0, effortStops.findIndex(stop => stop.value === activeEffort.value)))
const displayedEffortIndex = computed(() => pendingEffortIndex.value ?? selectedEffortIndex.value)
const selectedEffort = computed(() => {
  if (pendingEffortIndex.value != null) {
    return reasoningEffortLabel(effortStops[displayedEffortIndex.value]?.value ?? activeEffort.value)
  }
  if (props.sessionReasoningEffort == null) {
    return `跟随配置 · ${reasoningEffortLabel(props.config.reasoningEffort)}`
  }
  const choice = effortStops[displayedEffortIndex.value]?.value ?? activeEffort.value
  return reasoningEffortLabel(choice)
})
const modelLabel = computed(() => props.config.model.trim() || props.config.id)
const triggerTitle = computed(() => `模型：${modelLabel.value} · 推理强度：${selectedEffort.value}`)
const modelOptions = computed(() => props.configs.length ? props.configs : [props.config])
const sliderThumbSize = 16
const sliderTrackInset = sliderThumbSize / 2 + 1
const sliderTrackWidth = `calc(100% - ${sliderTrackInset * 2}px)`
const sliderLabelInset = sliderTrackInset + 1
const sliderLabelWidth = `calc(100% - ${sliderLabelInset * 2}px)`
function sliderStopPosition(index: number) {
  return `calc(${sliderTrackInset}px + ${sliderTrackWidth} * ${index / (effortStops.length - 1)})`
}
function sliderLabelPosition(index: number) {
  return `calc(${sliderLabelInset}px + ${sliderLabelWidth} * ${index / (effortStops.length - 1)})`
}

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
  const leftBound = Math.max((panelBounds?.left ?? 0) + 12, 12)
  const rightEdge = Math.min(panelBounds?.right ?? window.innerWidth, window.innerWidth) - 12
  const menuWidth = Math.min(menu.getBoundingClientRect().width, Math.max(0, rightEdge - leftBound))
  const centered = (anchorBounds.left + anchorBounds.right - menuWidth) / 2
  const rightBound = rightEdge - menuWidth
  const left = Math.max(leftBound, Math.min(centered, Math.max(leftBound, rightBound)))
  popoverStyle.value = { left: `${left - rootBounds.left}px` }
}

function close(restoreFocus = false) {
  if (!open.value) return
  modelsOpen.value = false
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}

async function showModelMenu() {
  modelsOpen.value = true
  await nextTick()
  positionPopover()
  popover.value?.querySelector<HTMLButtonElement>('.ai-model-picker-model-option[aria-selected="true"]')?.focus({ preventScroll: true })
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
  emit('setReasoningEffort', choice)
}

function resetEffortToConfig() {
  pendingEffortIndex.value = null
  emit('setReasoningEffort', null)
}

function selectModel(configId: string) {
  emit('selectConfig', configId)
  modelsOpen.value = false
  void nextTick(() => {
    positionPopover()
    modelTrigger.value?.focus({ preventScroll: true })
  })
}

function onPointerDown(event: PointerEvent) {
  if (event.target instanceof Node && !picker.value?.contains(event.target)) close()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    if (modelsOpen.value) {
      modelsOpen.value = false
      nextTick(() => {
        positionPopover()
        modelTrigger.value?.focus({ preventScroll: true })
      })
      return
    }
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
      <div v-if="!modelsOpen">
      <div class="ai-model-picker-heading-row">
        <div class="ai-model-picker-heading">{{ selectedEffort }}</div>
        <button v-if="sessionReasoningEffort != null" class="ai-model-picker-reset" type="button"
          title="恢复配置默认推理强度" aria-label="恢复配置默认推理强度" @click="resetEffortToConfig">
          <UiIcon name="refresh" size="12" />
        </button>
      </div>
      <button ref="modelTrigger" type="button" class="ai-model-picker-model" aria-haspopup="listbox" :aria-expanded="modelsOpen" @click="showModelMenu">
        <span>{{ modelLabel }} · {{ selectedConfigId }}</span>
        <UiIcon name="chevron-right" size="12" />
      </button>
      <div class="ai-model-picker-slider">
        <div class="ai-model-picker-track">
          <span v-for="(stop, index) in effortStops" :key="stop.value" class="ai-model-picker-stop"
            :class="{ active: index <= displayedEffortIndex, hidden: index === displayedEffortIndex }"
            :style="{ left: sliderStopPosition(index) }" aria-hidden="true" />
          <input class="ai-model-picker-range" type="range" min="0" :max="effortStops.length - 1" step="1"
            :value="displayedEffortIndex" :disabled="disabled" aria-label="推理强度"
            :aria-valuetext="selectedEffort" @input="selectEffort(Number(($event.target as HTMLInputElement).value))" @change="commitEffort" />
        </div>
        <div class="ai-model-picker-range-labels" aria-hidden="true">
          <span v-for="(stop, index) in effortStops" :key="stop.value" :style="{ left: sliderLabelPosition(index) }">{{ stop.label }}</span>
        </div>
      </div>
      <p class="ai-model-picker-hint">推理强度按会话保存；服务默认不额外发送强度参数。</p>
      </div>
      <div v-else class="ai-model-picker-model-page">
        <div class="ai-model-picker-model-menu-heading">选择模型</div>
        <div class="ai-model-picker-model-list" role="listbox" aria-label="选择模型">
          <button v-for="option in modelOptions" :key="option.id" type="button" role="option"
            :data-value="option.id" :aria-selected="option.id === selectedConfigId"
            class="ai-model-picker-model-option" @click="selectModel(option.id)">
            <span>{{ option.model.trim() || option.id }} · {{ option.id }}</span>
            <UiIcon v-if="option.id === selectedConfigId" name="check" size="14" />
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ai-model-picker { position: relative; flex: 0 1 auto; min-width: 0; max-width: 180px; margin-right: auto; }
.ai-model-picker-trigger { display: flex; align-items: center; justify-content: flex-start; gap: 5px; width: 100%; min-width: 0; height: var(--composer-control-size, 30px); padding: 0 7px; border: 0; border-radius: var(--composer-control-radius, 6px); background: transparent; color: var(--chat-muted, var(--text-secondary)); font: inherit; font-size: var(--ai-font-ui); cursor: pointer; }
.ai-model-picker-trigger > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-model-picker-trigger .ui-icon { flex: none; }
.ai-model-picker-trigger:hover:not(:disabled), .ai-model-picker-trigger[aria-expanded="true"] { background: var(--chat-hover, var(--bg-hover)); color: var(--chat-text, var(--text-primary)); }
.ai-model-picker-trigger:disabled { color: var(--chat-disabled, var(--text-muted)); cursor: default; }
.ai-model-picker-trigger:focus-visible, .ai-model-picker-range:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: 2px; }
.ai-model-picker-popover { position: absolute; z-index: 30; bottom: calc(100% + 8px); left: 0; width: min(260px, calc(100vw - 24px), calc(100cqw - 24px)); max-height: min(360px, 60vh); overflow: auto; padding: 10px 12px; border: 1px solid var(--chat-line, var(--border-default)); border-radius: 10px; background: var(--chat-surface, var(--bg-elevated)); color: var(--chat-text, var(--text-primary)); box-shadow: var(--shadow-popover); box-sizing: border-box; text-align: center; }
.ai-model-picker-heading-row { position: relative; display: flex; align-items: center; justify-content: center; min-height: 18px; }
.ai-model-picker-heading { min-height: 18px; padding: 0 22px; color: var(--text-primary); font-size: var(--font-md); font-weight: 500; line-height: 18px; }
.ai-model-picker-reset { position: absolute; right: 0; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--text-muted); cursor: pointer; }
.ai-model-picker-reset:hover { background: var(--bg-hover); color: var(--text-primary); }
.ai-model-picker-reset:focus-visible { outline: 2px solid var(--focus-border); outline-offset: -2px; }
.ai-model-picker-model { display: inline-flex; align-items: center; justify-content: center; gap: 3px; max-width: 100%; height: auto; min-height: 20px; margin-top: 1px; padding: 0 4px; border: 0; background: transparent; color: var(--text-secondary); font: inherit; font-size: var(--font-sm); line-height: 18px; cursor: pointer; }
.ai-model-picker-model:hover { color: var(--text-primary); }
.ai-model-picker-model:focus-visible { outline: 2px solid var(--focus-border); outline-offset: 1px; border-radius: var(--radius-xs); }
.ai-model-picker-model > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-model-picker-model .ui-icon { flex: none; }
.ai-model-picker-model-menu-heading { margin: 0 6px 4px; color: var(--text-muted); font-size: var(--font-xs); font-weight: var(--ai-weight-medium); line-height: 16px; text-align: left; }
.ai-model-picker-model-list { display: grid; gap: 2px; max-height: none; overflow: visible; margin: 0; padding: 0; border: 0; border-radius: var(--radius-md); background: transparent; text-align: left; }
.ai-model-picker-model-option { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; height: auto; min-height: 28px; padding: 4px 6px; border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--text-primary); text-align: left; white-space: normal; cursor: pointer; }
.ai-model-picker-model-option:hover, .ai-model-picker-model-option[aria-selected="true"] { background: var(--bg-active); }
.ai-model-picker-model-option > span { min-width: 0; overflow-wrap: anywhere; font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.ai-model-picker-model-option .ui-icon { flex: none; color: var(--accent-text, var(--chat-accent)); }
.ai-model-picker-slider { margin-top: 8px; }
.ai-model-picker-track { position: relative; height: 20px; border: 1px solid var(--border-subtle); border-radius: 999px; background: linear-gradient(to right, var(--chat-input-accent, var(--accent)) 0%, #38bdf8 52%, #c084fc 100%); box-sizing: border-box; }
.ai-model-picker-range { position: absolute; top: 0; left: 1px; width: calc(100% - 2px); height: 100%; margin: 0; padding: 0; appearance: none; border: 0; outline: 0; background: transparent; box-shadow: none; cursor: pointer; }
.ai-model-picker-range::-webkit-slider-runnable-track { height: 18px; border: 0; outline: 0; background: transparent; box-shadow: none; }
.ai-model-picker-range::-moz-range-track { height: 18px; border: 0; outline: 0; background: transparent; box-shadow: none; }
.ai-model-picker-range:focus, .ai-model-picker-range:focus-visible, .ai-model-picker-range:active { border: 0; outline: none; box-shadow: none; }
.ai-model-picker-range::-webkit-slider-thumb { width: 16px; height: 16px; margin-top: 1px; appearance: none; box-sizing: border-box; border: 2px solid transparent; border-radius: 50%; background: linear-gradient(var(--bg-elevated), var(--bg-elevated)) padding-box, linear-gradient(135deg, var(--chat-input-accent, var(--accent)), #38bdf8 52%, #c084fc) border-box; box-shadow: 0 1px 3px rgb(0 0 0 / 18%); }
.ai-model-picker-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 1px 3px rgb(0 0 0 / 18%); }
.ai-model-picker-range::-moz-range-thumb { width: 16px; height: 16px; box-sizing: border-box; border: 2px solid transparent; border-radius: 50%; background: linear-gradient(var(--bg-elevated), var(--bg-elevated)) padding-box, linear-gradient(135deg, var(--chat-input-accent, var(--accent)), #38bdf8 52%, #c084fc) border-box; box-shadow: 0 1px 3px rgb(0 0 0 / 18%); }
.ai-model-picker-range:focus-visible::-moz-range-thumb { box-shadow: 0 1px 3px rgb(0 0 0 / 18%); }
.ai-model-picker-range:disabled { cursor: default; }
.ai-model-picker-stop { position: absolute; z-index: 1; top: 50%; width: 5px; height: 5px; border-radius: 50%; background: rgb(255 255 255 / 68%); pointer-events: none; transform: translate(-50%, -50%); }
.ai-model-picker-stop.active { background: rgb(255 255 255 / 68%); }
.ai-model-picker-stop.hidden { opacity: 0; }
.ai-model-picker-range-labels { position: relative; height: 15px; margin: 4px 0 0; color: var(--text-muted); font-size: 11px; line-height: 15px; }
.ai-model-picker-range-labels > span { position: absolute; top: 0; white-space: nowrap; transform: translateX(-50%); }
.ai-model-picker-hint { margin: 6px 0 0; color: var(--text-muted); font-size: var(--font-xs); line-height: 1.4; text-align: left; text-wrap: balance; }
@container assistant-panel (max-width: 400px) { .ai-model-picker-popover { width: min(248px, calc(100vw - 24px), calc(100cqw - 24px)); padding: 9px 10px; } }
@container assistant-panel (max-width: 380px) { .ai-model-picker-trigger { padding: 0 5px; gap: 3px; } }
</style>
