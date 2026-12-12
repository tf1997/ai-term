<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  closeDesktopWindow,
  minimizeDesktopWindow,
  subscribeWindowMaximized,
  toggleMaximizeDesktopWindow
} from '../../shared/platform/windowChrome'

const maximized = ref(false)
let unlistenResize: (() => void) | null = null

async function handleMinimize() {
  await minimizeDesktopWindow()
}

async function handleToggleMaximize() {
  maximized.value = await toggleMaximizeDesktopWindow()
}

async function handleClose() {
  await closeDesktopWindow()
}

onMounted(async () => {
  unlistenResize = await subscribeWindowMaximized((value) => {
    maximized.value = value
  })
})

onBeforeUnmount(() => {
  unlistenResize?.()
  unlistenResize = null
})
</script>

<template>
  <div class="window-caption-controls" role="group" aria-label="窗口控制">
    <button
      class="window-caption-btn"
      type="button"
      title="最小化"
      aria-label="最小化窗口"
      @click="handleMinimize"
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <path d="M1 5.5h8" stroke="currentColor" stroke-width="1" shape-rendering="crispEdges" />
      </svg>
    </button>
    <button
      class="window-caption-btn"
      type="button"
      :title="maximized ? '还原' : '最大化'"
      :aria-label="maximized ? '还原窗口' : '最大化窗口'"
      @click="handleToggleMaximize"
    >
      <svg v-if="maximized" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <path d="M3 2.5V1.5h5.5V7h-1" stroke="currentColor" stroke-width="1" shape-rendering="crispEdges" />
        <rect x="1.5" y="3" width="5.5" height="5.5" stroke="currentColor" stroke-width="1" shape-rendering="crispEdges" />
      </svg>
      <svg v-else width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" stroke-width="1" shape-rendering="crispEdges" />
      </svg>
    </button>
    <button
      class="window-caption-btn window-caption-close"
      type="button"
      title="关闭"
      aria-label="关闭窗口"
      @click="handleClose"
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" stroke="currentColor" stroke-width="1.15" stroke-linecap="square" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.window-caption-controls {
  display: inline-flex;
  align-items: stretch;
  flex: 0 0 auto;
  height: 100%;
  margin-left: 4px;
}

.window-caption-btn {
  display: inline-grid;
  place-items: center;
  width: 46px;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--text-secondary, var(--workbench-muted));
  box-shadow: none;
  transition: background-color 110ms ease, color 110ms ease;
}

.window-caption-btn:hover:not(:disabled) {
  border-color: transparent;
  background: var(--bg-hover, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text-strong));
}

.window-caption-btn:active:not(:disabled) {
  background: var(--bg-active, var(--workbench-hover));
}

.window-caption-btn.window-caption-close:hover:not(:disabled) {
  background: #c42b1c;
  color: #ffffff;
}

.window-caption-btn.window-caption-close:active:not(:disabled) {
  background: #a52418;
  color: #ffffff;
}

.window-caption-btn:focus-visible {
  outline: 2px solid var(--focus-border, var(--border-strong));
  outline-offset: -2px;
}
</style>
