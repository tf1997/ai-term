<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'

const props = defineProps<{
  modelValue: string
  label: string
  title?: string
  icon?: 'terminal' | 'file' | 'eye-off' | 'shield' | 'alert'
  alignRight?: boolean
  showChevron?: boolean
  compactMenu?: boolean
  disabled?: boolean
  options: { value: string; label: string; description?: string }[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const open = ref(false)

async function toggle() {
  if (props.disabled) return
  if (open.value) { close(); return }
  open.value = true
  await nextTick()
  const options = menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]')
  const index = Math.max(0, props.options.findIndex(option => option.value === props.modelValue))
  options?.[index]?.focus()
}
function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}
function select(value: string) {
  if (props.disabled) return
  emit('update:modelValue', value)
  close(true)
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
  if (!(event.target instanceof Element) || !event.target.closest('[role="listbox"]')) return
  const options = Array.from(menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
  const index = options.indexOf(document.activeElement as HTMLButtonElement)
  if ((event.key === 'Enter' || event.key === ' ') && index >= 0) {
    event.preventDefault()
    options[index].click()
    return
  }
  const next = event.key === 'ArrowDown' ? (index + 1) % options.length
    : event.key === 'ArrowUp' ? (index - 1 + options.length) % options.length
    : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1
  if (next >= 0) { event.preventDefault(); options[next]?.focus() }
}
function outside(event: PointerEvent) {
  if (event.target instanceof Node && !root.value?.contains(event.target)) close()
}
function focusout(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !root.value?.contains(event.relatedTarget)) close()
}
watch(() => props.disabled, disabled => { if (disabled) close() })
onMounted(() => document.addEventListener('pointerdown', outside, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <div ref="root" class="composer-select" :class="{ 'icon-only': icon, 'has-chevron': showChevron, 'is-full-access': modelValue === 'full-access' }" @focusout="focusout">
    <button ref="trigger" class="composer-select-trigger" :class="{ 'is-open': open }" type="button"
      :disabled="disabled" :title="title || label" :aria-label="label" aria-haspopup="listbox" :aria-expanded="open"
      @click="toggle" @keydown.down.prevent="!open && toggle()" @keydown.up.prevent="!open && toggle()">
      <template v-if="icon">
        <UiIcon :name="icon" size="14" />
        <UiIcon v-if="showChevron" name="chevron-down" size="10" class="permission-chevron" />
      </template>
      <template v-else>
        <span>{{ options.find(option => option.value === modelValue)?.label || modelValue || label }}</span>
        <UiIcon name="chevron-right" size="12" class="select-chevron" />
      </template>
    </button>
    <div v-if="open" ref="menu" class="composer-select-menu" :class="{ 'align-right': alignRight, 'is-compact': compactMenu }" @keydown="keydown">
      <div class="composer-select-heading">
        <span>{{ label }}</span>
      </div>
      <div role="listbox" :aria-label="label">
        <button v-for="option in options" :key="option.value" type="button" role="option" tabindex="-1" :data-value="option.value" :aria-selected="option.value === modelValue"
          class="composer-select-option" @click="select(option.value)">
          <span class="composer-select-copy"><span>{{ option.label }}</span><small v-if="option.description">{{ option.description }}</small></span>
          <UiIcon v-if="option.value === modelValue" name="check" size="15" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.composer-select { position: static; min-width: 0; }
.composer-select-trigger { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: var(--composer-control-size, 30px); min-height: var(--composer-control-size, 30px); padding: 0 7px; border: 0; border-radius: var(--composer-control-radius, 6px); background: transparent; color: var(--chat-muted, var(--text-secondary)); font: inherit; font-size: var(--ai-font-ui); cursor: pointer; line-height: var(--ai-leading-ui); }
.composer-select-trigger > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer-select-trigger .ui-icon { flex: none; }
.composer-select-trigger:hover:not(:disabled), .composer-select-trigger.is-open { background: var(--chat-hover, var(--bg-hover)); color: var(--chat-text, var(--text-primary)); }
.composer-select-trigger:disabled { opacity: 1; color: var(--chat-disabled, var(--text-muted)); cursor: default; }
.composer-select-trigger:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: -2px; }
.select-chevron { transform: rotate(90deg); }
.is-open .select-chevron { transform: rotate(-90deg); }
.icon-only { flex: 0 0 var(--composer-control-size, 30px); }
.icon-only .composer-select-trigger { padding: 0; }
.icon-only.has-chevron .composer-select-trigger { gap: 2px; }
.composer-select-menu { position: absolute; z-index: 20; bottom: calc(100% + 8px); left: 0; width: 256px; max-width: calc(100cqw - 32px); max-height: min(320px, 50vh); overflow: auto; padding: 5px; border: 1px solid var(--chat-line, var(--border-default)); border-radius: var(--ai-card-radius, var(--radius-md)); background: var(--chat-surface, var(--bg-elevated)); color: var(--chat-text, var(--text-primary)); box-shadow: var(--shadow-popover); }
.composer-select-menu.is-compact { width: 180px; padding: 4px; }
.icon-only .composer-select-menu { left: auto; right: 0; }
.composer-select-menu.align-right { left: auto; right: 0; }
.icon-only.is-full-access .composer-select-trigger { color: var(--danger); }
.composer-select-copy strong { font-weight: var(--ai-weight-medium); }
.composer-select-heading { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 2px 8px 4px; font-size: var(--ai-font-ui); font-weight: var(--ai-weight-medium); color: var(--chat-muted, var(--text-secondary)); line-height: var(--ai-leading-ui); }
.composer-select-heading > span { min-width: 0; }
.chat-config-select .composer-select-menu > [role="listbox"], .script-composer-config .composer-select-menu > [role="listbox"] { display: grid; gap: 6px; }
.composer-select-option { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 36px; padding: 6px 8px; border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--chat-text, var(--text-primary)); text-align: left; cursor: pointer; }
.is-compact .composer-select-option { height: auto; min-height: 32px; gap: 8px; padding: 6px 8px; white-space: normal; }
.composer-select-option:hover, .composer-select-option:focus-visible { background: var(--chat-hover, var(--bg-hover)); outline: none; }
.composer-select-option[aria-selected="true"] { background: var(--bg-active, var(--chat-hover)); font-weight: var(--ai-weight-medium); }
.composer-select-option > .ui-icon { flex: none; color: var(--accent-text, var(--chat-accent)); }
.composer-select-copy { display: grid; gap: 3px; flex: 1; min-width: 0; font-size: var(--ai-font-ui); overflow-wrap: anywhere; line-height: var(--ai-leading-ui); }
.composer-select-copy small { color: var(--chat-muted, var(--text-secondary)); font-size: 11px; font-weight: var(--ai-weight-normal); line-height: var(--ai-leading-ui); }
</style>
