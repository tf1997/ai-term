import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeReasoningEffort, reasoningEffortLabel, sessionReasoningConfig } from '../../src/domains/ai/domain/reasoningEffort'

const config = { id: 'primary', model: 'reasoning-model', reasoningEffort: 'medium' }

test('会话默认跟随模型推理强度，并能覆盖或恢复跟随', () => {
  assert.equal(sessionReasoningConfig(config).reasoningEffort, 'medium')
  assert.equal(sessionReasoningConfig(config, null).reasoningEffort, 'medium')
  assert.equal(sessionReasoningConfig(config, 'high').reasoningEffort, 'high')
  assert.equal(sessionReasoningConfig(config, 'default').reasoningEffort, 'default')
  assert.equal(reasoningEffortLabel('xhigh'), '极高')
})

test('旧配置与未知强度回退到服务默认', () => {
  assert.equal(normalizeReasoningEffort(undefined), 'default')
  assert.equal(normalizeReasoningEffort('invalid'), 'default')
  assert.equal(sessionReasoningConfig({ ...config, reasoningEffort: undefined }).reasoningEffort, 'default')
  assert.equal(sessionReasoningConfig(config, 'invalid').reasoningEffort, 'default')
})
