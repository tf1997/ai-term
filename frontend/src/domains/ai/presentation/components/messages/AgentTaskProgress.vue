<script setup lang="ts">
import { computed } from 'vue'
import type { AiMessage } from '../../../domain/conversation'
import { agentPlanProgress } from '../../../domain/agentTaskProgress'
import AgentStepDetails from './AgentStepDetails.vue'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'

const props = defineProps<{ message: AiMessage }>()
const plan = computed(() => props.message.agentPlan)
const checks = computed(() => props.message.agentVerifications ?? [])
const progress = computed(() => agentPlanProgress(plan.value))
const labels = { pending: '待执行', 'in-progress': '进行中', completed: '已完成', waiting: '等待输入', skipped: '已跳过', cancelled: '已取消', failed: '失败' }
const checkLabels = { pending: '待验证', passed: '通过', failed: '失败', unavailable: '尚无法确认' }
const outcomeLabels = { verified: '已验证', partial: '部分完成', unverified: '尚未验证', 'verification-failed': '验证失败' }
const evidence = (stepId?: string) => props.message.agentSteps?.find(step => step.id === stepId)
</script>

<template>
  <section
    v-if="plan || checks.length || (!message.streaming && message.agentOutcome && message.agentSteps?.length)"
    class="agent-task-progress"
    :class="{ 'is-compact-only': !plan && !checks.length }"
    aria-label="任务计划与验证"
  >
    <details v-if="plan" class="task-plan" :open="message.streaming">
      <summary class="task-disclosure-summary" title="点击展开或收起任务计划">
        <UiIcon class="task-chevron" name="chevron-right" size="13" />
        <span class="task-plan-title">任务计划</span>
        <span class="task-plan-version">v{{ plan.version }}</span>
        <span class="task-plan-counts">已完成 {{ progress.completed }} · 剩余 {{ progress.remaining }}<template v-if="progress.skipped"> · 跳过 {{ progress.skipped }}</template><template v-if="progress.cancelled"> · 取消 {{ progress.cancelled }}</template></span>
      </summary>
      <div class="task-plan-body">
        <p v-if="plan.reason" class="task-plan-reason">{{ plan.reason }}</p>
        <ol class="task-plan-list">
          <li v-for="item in plan.items" :key="item.id" :data-plan-id="item.id" :data-plan-status="item.status">
            <span class="task-plan-badge" :data-status="item.status">{{ labels[item.status] }}</span>
            <div class="task-plan-item-body">
              <span class="task-plan-desc">{{ item.description }}</span>
              <div v-if="item.stepIds.length || item.userConfirmation" class="task-plan-item-meta">
                <small v-if="item.stepIds.length">关联 {{ item.stepIds.length }} 步</small>
                <small v-if="item.userConfirmation" :data-user-confirmation="item.userConfirmation.messageId">用户确认 · {{ new Date(item.userConfirmation.confirmedAt).toLocaleString() }}</small>
              </div>
            </div>
          </li>
        </ol>
        <details v-if="plan.changes.length > 1" class="task-plan-changes">
          <summary class="task-disclosure-summary is-sub">
            <UiIcon class="task-chevron" name="chevron-right" size="12" />
            <span>计划调整记录（{{ plan.changes.length }}）</span>
          </summary>
          <div class="task-plan-changes-body">
            <p v-for="change in plan.changes" :key="change.version">版本 {{ change.version }} · {{ change.reason }}</p>
          </div>
        </details>
      </div>
    </details>
    <div class="task-verification-row" :class="{ 'has-divider': Boolean(plan) }">
      <span class="task-verification-heading" :data-outcome="message.agentOutcome || 'unverified'">{{ outcomeLabels[message.agentOutcome || 'unverified'] }}</span>
      <span v-if="!checks.length" class="task-verification-note">尚未记录任务结果检查</span>
    </div>
    <details v-for="check in checks" :key="check.id" class="task-verification" :data-verification-id="check.id" :data-verification-status="check.status">
      <summary class="task-disclosure-summary" title="点击展开或收起验证详情">
        <UiIcon class="task-chevron" name="chevron-right" size="13" />
        <span class="task-check-badge" :data-status="check.status">{{ checkLabels[check.status] }}</span>
        <span class="task-check-purpose">{{ check.purpose }}</span>
        <small>{{ check.required ? '必要项' : '补充项' }}</small>
      </summary>
      <div class="task-verification-body">
        <p>预期：{{ check.check.expected }}</p>
        <pre>{{ check.actual }}</pre>
        <p v-if="check.check.stepId">证据步骤：{{ evidence(check.check.stepId)?.reason || check.check.stepId }}</p>
        <p v-if="check.observedAt">记录时间：{{ new Date(check.observedAt).toLocaleString() }}</p>
        <AgentStepDetails v-if="evidence(check.check.stepId)" :command="evidence(check.check.stepId)!.sensitive ? '[敏感命令已隐藏]' : evidence(check.check.stepId)!.command" :output="evidence(check.check.stepId)!.sensitive ? '[敏感输出已隐藏]' : evidence(check.check.stepId)!.output" :exit-code="evidence(check.check.stepId)!.exitCode" details-title="验证依据" />
      </div>
    </details>
    <p v-if="checks.length && message.agentOutcome === 'unverified'" class="task-verification-note is-block">仍有检查缺失或无法确认；进程退出成功本身不能证明任务目标已达成。</p>
  </section>
</template>

<style scoped>
.agent-task-progress { display: grid; gap: 6px; margin: 2px 0; padding: 6px 8px; border: 1px solid var(--border-subtle, var(--chat-line)); border-radius: 8px; background: var(--bg-chrome, var(--chat-elevated)); color: var(--chat-text); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); min-width: 0; overflow-wrap: anywhere; }
.agent-task-progress.is-compact-only { padding: 6px 10px; }
.task-disclosure-summary { cursor: pointer; display: flex; align-items: center; gap: 6px; min-height: 26px; padding: 3px 6px; margin: -2px -4px; border-radius: 6px; list-style: none; user-select: none; transition: background-color 120ms ease, color 120ms ease; }
.task-disclosure-summary::-webkit-details-marker { display: none; }
.task-disclosure-summary:hover { background: var(--bg-hover, var(--chat-hover)); }
.task-disclosure-summary:focus-visible { outline: 2px solid var(--focus-border, var(--chat-line)); outline-offset: -1px; }
.task-disclosure-summary.is-sub { min-height: 24px; color: var(--chat-muted); font-size: 11px; }
.task-chevron { flex: none; color: var(--chat-muted); transition: transform 140ms ease, color 120ms ease; }
.task-disclosure-summary:hover .task-chevron { color: var(--chat-text); }
details[open] > .task-disclosure-summary .task-chevron { transform: rotate(90deg); }
.task-plan-title { font-weight: 600; color: var(--chat-text); flex: none; }
.task-plan-version { padding: 0 5px; border-radius: 4px; background: var(--bg-track, var(--chat-hover)); color: var(--chat-muted); font-size: 11px; font-variant-numeric: tabular-nums; flex: none; }
.task-plan-counts { color: var(--chat-muted); font-variant-numeric: tabular-nums; margin-left: auto; font-size: 11px; white-space: nowrap; }
.task-plan-body { display: grid; gap: 8px; padding: 6px 4px 2px; }
.task-plan-reason { margin: 0; color: var(--chat-muted); font-size: 12px; line-height: 1.55; }
.task-plan-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 7px; }
.task-plan-list > li { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 8px; }
.task-plan-item-body { display: grid; gap: 2px; min-width: 0; }
.task-plan-item-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--chat-muted); }
.task-plan-badge, .task-check-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; height: 19px; padding: 0 6px; margin-top: 1px; border-radius: 4px; background: var(--bg-track, var(--chat-hover)); color: var(--chat-muted); font-size: 11px; font-weight: 500; flex: none; white-space: nowrap; }
.task-plan-badge[data-status="completed"], .task-check-badge[data-status="passed"] { background: var(--accent-soft, var(--chat-accent-soft)); color: var(--accent-text, var(--chat-accent)); }
.task-plan-badge[data-status="failed"], .task-check-badge[data-status="failed"] { background: var(--danger-soft, var(--chat-danger-soft)); color: var(--danger, var(--chat-danger)); }
.task-plan-badge[data-status="in-progress"], .task-plan-badge[data-status="waiting"] { background: var(--warning-soft, var(--chat-warning-soft)); color: var(--warning, var(--chat-warning)); }
.task-plan-desc, .task-check-purpose { min-width: 0; color: var(--chat-text); line-height: 1.5; }
.task-check-purpose { flex: 1; }
.task-plan-changes { padding-top: 4px; border-top: 1px solid var(--border-subtle, var(--chat-line)); }
.task-plan-changes-body { display: grid; gap: 4px; padding: 4px 0 0 18px; color: var(--chat-muted); }
.task-plan-changes-body p, .task-verification-body p { margin: 0; }
small { color: var(--chat-muted); font-size: 11px; flex: none; }
.task-verification-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; padding: 0 2px; }
.task-verification-row.has-divider { padding-top: 6px; border-top: 1px solid var(--border-subtle, var(--chat-line)); }
.task-verification-heading { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 999px; background: var(--bg-track, var(--chat-hover)); color: var(--chat-muted); font-size: 11px; font-weight: var(--ai-weight-medium); }
.task-verification-heading[data-outcome="verified"] { background: var(--accent-soft, var(--chat-accent-soft)); color: var(--accent-text, var(--chat-accent)); }
.task-verification-heading[data-outcome="partial"] { background: var(--warning-soft, var(--chat-warning-soft)); color: var(--warning, var(--chat-warning)); }
.task-verification-heading[data-outcome="verification-failed"] { background: var(--danger-soft, var(--chat-danger-soft)); color: var(--danger, var(--chat-danger)); }
.task-verification-note { color: var(--chat-muted); font-size: 11px; }
.task-verification-note.is-block { margin: 2px 2px 0; }
.task-verification { padding-top: 6px; border-top: 1px solid var(--border-subtle, var(--chat-line)); }
.task-verification-body { display: grid; gap: 6px; padding: 6px 4px 2px 19px; }
pre { margin: 0; padding: 8px; border-radius: 6px; background: var(--bg-canvas, var(--chat-surface)); border: 1px solid var(--border-subtle, var(--chat-line)); max-height: 180px; overflow: auto; white-space: pre-wrap; font: var(--ai-font-ui)/var(--ai-leading-ui) var(--font-mono); }
</style>
