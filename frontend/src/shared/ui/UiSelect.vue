<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiIcon from './UiIcon.vue'

export interface UiSelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

const props = defineProps<{
  modelValue: string
  options: readonly UiSelectOption[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const menuStyle = ref<Record<string, string>>({})

const selectedOption = computed(() =>
  props.options.find((item) => item.value === props.modelValue)
)

const displayLabel = computed(() =>
  selectedOption.value?.label || props.placeholder || props.modelValue || '请选择'
)

function positionMenu() {
  const el = trigger.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const margin = 8
  const estimatedHeight = Math.min(280, Math.max(80, props.options.length * 34 + 12))
  const spaceBelow = window.innerHeight - rect.bottom - margin
  const spaceAbove = rect.top - margin
  const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
  const width = Math.min(Math.max(rect.width, 160), window.innerWidth - margin * 2)
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
  if (openUpward) {
    menuStyle.value = {
      left: `${left}px`,
      bottom: `${window.innerHeight - rect.top + 4}px`,
      width: `${width}px`,
      maxHeight: `${Math.max(120, Math.min(300, spaceAbove))}px`
    }
  } else {
    menuStyle.value = {
      left: `${left}px`,
      top: `${rect.bottom + 4}px`,
      width: `${width}px`,
      maxHeight: `${Math.max(120, Math.min(300, spaceBelow))}px`
    }
  }
}

async function openMenu() {
  if (props.disabled || open.value) return
  positionMenu()
  open.value = true
  await nextTick()
  const buttons = Array.from(menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])
  const current = buttons.find((button) => button.dataset.value === props.modelValue) ?? buttons[0]
  current?.focus({ preventScroll: true })
}

function closeMenu(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}

function toggle() {
  if (open.value) closeMenu(true)
  else void openMenu()
}

function selectValue(value: string) {
  if (props.disabled) return
  if (value !== props.modelValue) {
    emit('update:modelValue', value)
    emit('change', value)
  }
  closeMenu(true)
}

function handleMenuKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
    return
  }
  if (event.key === 'Tab') {
    closeMenu(false)
    return
  }
  const items = Array.from(menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])
  if (!items.length) return
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'Enter' || event.key === ' ') {
    if (index >= 0) {
      event.preventDefault()
      items[index].click()
    }
    return
  }
  let next = -1
  if (event.key === 'ArrowDown') next = (index + 1) % items.length
  else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = items.length - 1
  if (next >= 0) {
    event.preventDefault()
    items[next].focus()
  }
}

function handleOutsidePointer(event: PointerEvent) {
  if (!open.value || !(event.target instanceof Node)) return
  if (trigger.value?.contains(event.target) || menu.value?.contains(event.target)) return
  closeMenu(false)
}

function handleViewportChange(event: Event) {
  if (!open.value) return
  if (event.target instanceof Node && menu.value?.contains(event.target)) return
  closeMenu(false)
}

watch(() => props.disabled, (disabled) => {
  if (disabled) closeMenu(false)
})

onMounted(() => {
  document.addEventListener('pointerdown', handleOutsidePointer, true)
  window.addEventListener('resize', handleViewportChange)
  window.addEventListener('scroll', handleViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleOutsidePointer, true)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('scroll', handleViewportChange, true)
})
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="ui-select-trigger"
    :class="{ 'is-open': open, 'is-placeholder': !selectedOption }"
    :disabled="disabled"
    :aria-label="ariaLabel"
    aria-haspopup="listbox"
    :aria-expanded="open"
    @click="toggle"
    @keydown.down.prevent="openMenu"
    @keydown.up.prevent="openMenu"
  >
    <span class="ui-select-value">{{ displayLabel }}</span>
    <UiIcon name="chevron-down" size="14" class="ui-select-chevron" />
  </button>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menu"
      class="ui-select-menu"
      :class="{ 'has-descriptions': options.some(option => option.description) }"
      :style="menuStyle"
      role="listbox"
      :aria-label="ariaLabel"
      @keydown="handleMenuKeydown"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="option"
        tabindex="-1"
        class="ui-select-option"
        :data-value="option.value"
        :disabled="option.disabled"
        :aria-selected="option.value === modelValue"
        @click="selectValue(option.value)"
      >
        <span class="ui-select-option-copy">
          <span class="ui-select-option-label">{{ option.label }}</span>
          <small v-if="option.description" class="ui-select-option-desc">{{ option.description }}</small>
        </span>
        <UiIcon v-if="option.value === modelValue" name="check" size="14" class="ui-select-check" />
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.ui-select-trigger {
  width: 100%;
  min-width: 0;
  height: var(--control-h, 32px);
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 9px 0 10px;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-elevated, var(--workbench-panel-strong));
  color: var(--text-primary, var(--workbench-text));
  font: inherit;
  font-size: var(--font-sm);
  text-align: left;
  box-shadow: none;
  cursor: pointer;
}

.ui-select-trigger:hover:not(:disabled) {
  border-color: var(--border-strong, var(--workbench-line));
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

.ui-select-trigger.is-open,
.ui-select-trigger:focus-visible {
  border-color: var(--focus-border, var(--border-strong));
  box-shadow: 0 0 0 2px var(--focus-ring, var(--bg-active));
  outline: none;
}

.ui-select-trigger.is-placeholder .ui-select-value {
  color: var(--text-muted, var(--workbench-muted));
}

.ui-select-value {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-select-chevron {
  flex: none;
  color: var(--text-secondary, var(--workbench-muted));
  transition: transform 140ms ease;
}

.ui-select-trigger.is-open .ui-select-chevron {
  transform: rotate(180deg);
  color: var(--text-primary, var(--workbench-text));
}

.ui-select-menu {
  position: fixed;
  z-index: 2350;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-elevated, var(--workbench-panel-strong));
  color: var(--text-primary, var(--workbench-text));
  box-shadow: var(--shadow-popover);
}

.ui-select-menu.has-descriptions {
  gap: 6px;
}

.ui-select-option {
  width: 100%;
  min-height: 30px;
  height: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--radius-xs, 4px);
  background: transparent;
  color: var(--text-primary, var(--workbench-text));
  font-size: var(--font-sm);
  line-height: 1.4;
  text-align: left;
  white-space: normal;
  box-shadow: none;
  cursor: pointer;
}

.ui-select-option:hover:not(:disabled),
.ui-select-option:focus-visible:not(:disabled) {
  background: var(--bg-hover, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text-strong));
  outline: none;
}

.ui-select-option[aria-selected="true"] {
  background: var(--bg-active, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text));
  font-weight: 500;
}

.ui-select-option:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ui-select-option-copy {
  min-width: 0;
  flex: 1;
  display: grid;
  gap: 2px;
}

.ui-select-option-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.ui-select-option-desc {
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-xs);
  font-weight: 400;
}

.ui-select-check {
  flex: none;
  color: var(--accent-text, var(--workbench-accent-strong));
}
</style>
