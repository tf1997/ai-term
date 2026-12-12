<script setup lang="ts">
import { computed, type Component } from 'vue'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  History,
  Info,
  KeyRound,
  List,
  Maximize2,
  Moon,
  MoreHorizontal,
  Network,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Terminal,
  Trash2,
  Upload,
  X
} from 'lucide-vue-next'

export type UiIconName =
  | 'ai'
  | 'alert'
  | 'arrow-down'
  | 'arrow-left'
  | 'arrow-right'
  | 'arrow-up'
  | 'check'
  | 'chevron-down'
  | 'chevron-right'
  | 'close'
  | 'copy'
  | 'database'
  | 'download'
  | 'edit'
  | 'external-link'
  | 'eye'
  | 'eye-off'
  | 'file'
  | 'folder'
  | 'folder-open'
  | 'history'
  | 'info'
  | 'key'
  | 'list'
  | 'maximize'
  | 'more'
  | 'moon'
  | 'network'
  | 'pin'
  | 'play'
  | 'plus'
  | 'refresh'
  | 'save'
  | 'script'
  | 'search'
  | 'server'
  | 'settings'
  | 'shield'
  | 'stop'
  | 'sun'
  | 'terminal'
  | 'trash'
  | 'upload'

const ICONS: Record<UiIconName, Component> = {
  ai: Sparkles,
  alert: AlertTriangle,
  'arrow-down': ArrowDown,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-up': ArrowUp,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  close: X,
  copy: Copy,
  database: Database,
  download: Download,
  edit: Pencil,
  'external-link': ExternalLink,
  eye: Eye,
  'eye-off': EyeOff,
  file: FileText,
  folder: Folder,
  'folder-open': FolderOpen,
  history: History,
  info: Info,
  key: KeyRound,
  list: List,
  maximize: Maximize2,
  more: MoreHorizontal,
  moon: Moon,
  network: Network,
  pin: Pin,
  play: Play,
  plus: Plus,
  refresh: RefreshCw,
  save: Save,
  script: FileCode2,
  search: Search,
  server: Server,
  settings: Settings,
  shield: ShieldCheck,
  stop: Square,
  sun: Sun,
  terminal: Terminal,
  trash: Trash2,
  upload: Upload
}

const props = defineProps<{
  name: UiIconName
  size?: number | string
}>()

const iconComponent = computed(() => ICONS[props.name])
const resolvedSize = computed(() => Number(props.size ?? 16) || 16)
</script>

<template>
  <component
    :is="iconComponent"
    class="ui-icon"
    :size="resolvedSize"
    :stroke-width="1.75"
    aria-hidden="true"
  />
</template>
