<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { registerAppDialogHost, useAppDialogState } from './appDialog'
import { trapTabFocus } from './overlays'
import UiIcon from './UiIcon.vue'

const { activeDialog, resolveDialog } = useAppDialogState()
const inputValue = ref('')
const dialogEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const confirmBtn = ref<HTMLButtonElement | null>(null)

let unregisterHost: (() => void) | null = null

watch(activeDialog, (dialog) => {
  if (!dialog) return
  inputValue.value = dialog.defaultValue
  void nextTick(() => {
    if (dialog.kind === 'prompt' && inputEl.value) {
      inputEl.value.focus()
      inputEl.value.select()
    } else {
      confirmBtn.value?.focus()
    }
  })
})

function cancel() {
  const dialog = activeDialog.value
  if (!dialog) return
  if (dialog.kind === 'alert') resolveDialog(true)
  else if (dialog.kind === 'prompt') resolveDialog(null)
  else resolveDialog(false)
}

function submit() {
  const dialog = activeDialog.value
  if (!dialog) return
  if (dialog.kind === 'prompt') resolveDialog(inputValue.value)
  else resolveDialog(true)
}

function handleKeydown(event: KeyboardEvent) {
  if (!activeDialog.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    cancel()
    return
  }
  if (dialogEl.value) trapTabFocus(event, dialogEl.value)
}

onMounted(() => {
  unregisterHost = registerAppDialogHost()
})

onBeforeUnmount(() => {
  unregisterHost?.()
  unregisterHost = null
})
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog-motion">
      <div
        v-if="activeDialog"
        class="modal-backdrop app-dialog-backdrop"
        @mousedown.self="cancel"
        @keydown="handleKeydown"
      >
        <form
          ref="dialogEl"
          class="modal app-dialog-card"
          :class="{ 'is-danger': activeDialog.danger }"
          role="alertdialog"
          aria-modal="true"
          :aria-labelledby="`app-dialog-title-${activeDialog.id}`"
          :aria-describedby="`app-dialog-message-${activeDialog.id}`"
          @submit.prevent="submit"
        >
          <header class="app-dialog-head">
            <span class="app-dialog-icon" :class="{ danger: activeDialog.danger }">
              <UiIcon :name="activeDialog.danger ? 'alert' : 'info'" size="16" />
            </span>
            <strong :id="`app-dialog-title-${activeDialog.id}`">{{ activeDialog.title }}</strong>
            <button
              class="icon-button app-dialog-close"
              type="button"
              title="关闭"
              aria-label="关闭对话框"
              @click="cancel"
            >
              <UiIcon name="close" size="15" />
            </button>
          </header>
          <div class="app-dialog-body">
            <p :id="`app-dialog-message-${activeDialog.id}`" class="app-dialog-message">{{ activeDialog.message }}</p>
            <input
              v-if="activeDialog.kind === 'prompt'"
              ref="inputEl"
              v-model="inputValue"
              class="app-dialog-input"
              type="text"
              :placeholder="activeDialog.placeholder"
              autocomplete="off"
              spellcheck="false"
            />
          </div>
          <footer class="app-dialog-actions">
            <button
              v-if="activeDialog.kind !== 'alert'"
              type="button"
              class="app-dialog-cancel"
              @click="cancel"
            >
              {{ activeDialog.cancelLabel }}
            </button>
            <button
              ref="confirmBtn"
              type="submit"
              :class="activeDialog.danger ? 'app-dialog-danger' : 'primary'"
            >
              {{ activeDialog.confirmLabel }}
            </button>
          </footer>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.app-dialog-backdrop {
  z-index: 2400;
}

.app-dialog-card {
  width: min(420px, calc(100vw - 32px));
  display: grid;
  gap: 0;
  padding: 0;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-lg, 12px);
  background: var(--bg-panel, var(--workbench-panel));
  color: var(--text-primary, var(--workbench-text));
  box-shadow: var(--shadow-modal);
  overflow: hidden;
}

.app-dialog-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px 12px 16px;
  border-bottom: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-chrome, var(--workbench-panel-strong));
}

.app-dialog-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-track, var(--workbench-hover));
  color: var(--text-secondary, var(--workbench-muted));
}

.app-dialog-icon.danger {
  background: var(--danger-soft, var(--workbench-danger-soft));
  color: var(--danger, var(--workbench-danger));
}

.app-dialog-head strong {
  flex: 1;
  min-width: 0;
  font-size: var(--font-lg);
  font-weight: 600;
  color: var(--text-primary, var(--workbench-text-strong));
}

.app-dialog-close {
  width: 28px;
  min-width: 28px;
  height: 28px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary, var(--workbench-muted));
}

.app-dialog-close:hover:not(:disabled) {
  background: var(--bg-hover, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text-strong));
}

.app-dialog-body {
  display: grid;
  gap: 12px;
  padding: 16px;
}

.app-dialog-message {
  margin: 0;
  max-height: min(260px, 42vh);
  overflow: auto;
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-md);
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.app-dialog-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-elevated, var(--workbench-panel-strong));
  color: var(--text-primary, var(--workbench-text));
  font-size: var(--font-md);
}

.app-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

.app-dialog-actions button {
  height: 30px;
  min-width: 72px;
  padding: 0 14px;
  font-size: var(--font-sm);
}

.app-dialog-cancel {
  border-color: var(--border-default, var(--workbench-line));
  background: transparent;
  color: var(--text-secondary, var(--workbench-muted));
}

.app-dialog-cancel:hover:not(:disabled) {
  background: var(--bg-hover, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text-strong));
}

.app-dialog-danger {
  border-color: transparent;
  background: var(--danger, #e56572);
  color: #ffffff;
  font-weight: 500;
}

.app-dialog-danger:hover:not(:disabled) {
  border-color: transparent;
  background: var(--danger-hover, #a82a38);
  color: #ffffff;
}

.app-dialog-danger:active:not(:disabled) {
  border-color: transparent;
  background: var(--danger-active, #8f222e);
  color: #ffffff;
}
</style>
