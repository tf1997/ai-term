import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer } from 'vue'
import { useTerminalCapture } from '../../src/domains/terminal/application/useTerminalCapture'
import { createInternalTerminalOutputFilter } from '../../src/domains/terminal/domain/internalTerminalOutput'

globalThis.window ??= globalThis
const renderer = createRenderer({ createElement: () => ({}), createText: () => ({}), createComment: () => ({}), insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {}, parentNode: () => null, nextSibling: () => null })
const osc = value => `\x1b]133;${value}\x07`
function fixture({ markers = true, load = false, prepare, paste = false } = {}) {
  let capture, session = 'session', loaded = false, sequence = 0
  const writes = []
  const app = renderer.createApp({ setup() {
    capture = useTerminalCapture({
      getSessionId: () => session,
      bracketedPasteEnabled: () => paste,
      getShellIntegration: () => ({ tracker: { sawMarkers: true } }),
      commandExecutionReadiness: () => 'ready',
      executeCommand: () => { throw Error('native bypass') },
      enableShellIntegration: () => load,
      prepareProbe: async probe => {
        await prepare?.(probe)
        return { source: probe.kind, capture: { kind: 'sentinel', nonce: `probe${++sequence}`, internal: true } }
      },
      cancelIntent: async () => {},
      dispatchIntent: intent => {
        writes.push(intent)
        if (intent.source === 'shell-integration') loaded = true
        const value = intent.source === 'capture' || intent.source === 'bracketed-capture' ? 7 : 0
        const output = intent.source === 'bracketed-capture' ? 'AI_TERM_MULTILINE_FIRST\r\n' + osc('C') + '\nAI_TERM_CAPTURE_OK\r\n' : intent.source === 'capture' ? 'AI_TERM_CAPTURE_OK\r\n' : ''
        const framed = `\r\n__AI_TERM_${intent.capture.nonce}B__\r\n${output}\r\n__AI_TERM_${intent.capture.nonce}E__:${value}\r\n`
        queueMicrotask(() => capture.ingestCaptureOutput(markers || loaded ? osc('C') + framed + osc(`D;${value}`) + osc('A') + osc('B') : framed))
        return true
      },
    })
    return () => null
  } })
  app.mount({})
  return { capture, writes, disablePaste: () => { paste = false }, close: () => app.unmount(), reconnect: () => { session = 'new'; capture.abortActiveCapture('reconnected') } }
}

test('Ctrl+C 只发送一次，完成、取消或重连后的句柄不能影响后续命令', async () => {
  for (const ending of ['completed', 'cancelled', 'reconnected']) {
    let capture, session = 'original', interrupts = 0
    const app = renderer.createApp({ setup() {
      capture = useTerminalCapture({
        getSessionId: () => session, getShellIntegration: () => undefined,
        commandExecutionReadiness: () => 'ready', executeCommand: () => true,
        dispatchIntent: () => true, interruptCommand: () => { interrupts++; return true }
      })
      return () => null
    } })
    app.mount({})
    try {
      const handle = capture.runCommandAndCapture('tail -f app.log', { intent: {
        source: 'tail -f app.log', capture: { kind: 'sentinel', nonce: 'interrupt', internal: false }
      } })
      capture.ingestCaptureOutput('\n__AI_TERM_interruptB__\npartial\n')
      if (ending === 'completed') {
        assert.equal(handle.interrupt(), true)
        assert.equal(handle.interrupt(), false)
        capture.ingestCaptureOutput('\n__AI_TERM_interruptE__:130\n')
        assert.equal((await handle.result).exitCode, 130)
      } else if (ending === 'cancelled') handle.cancel()
      else { session = 'new'; capture.abortActiveCapture('reconnected') }
      assert.equal(handle.interrupt(), false, ending)
      assert.equal(interrupts, ending === 'completed' ? 1 : 0)
    } finally { app.unmount() }
  }
})

test('哨兵采集明确绑定到意图后，中断会恢复被隐藏的输出；标记模式不切换过滤器', async () => {
  let capture, resumes = 0
  const app = renderer.createApp({ setup() {
    capture = useTerminalCapture({
      getSessionId: () => 'session', getShellIntegration: () => ({ tracker: { armCommandCapture: () => ({ peekOutput: () => '', dispose() {} }) } }),
      commandExecutionReadiness: () => 'ready', executeCommand: () => true,
      dispatchIntent: () => true,
      interruptCommand: () => true,
      resumeCapturedOutput: () => { resumes++ }
    })
    return () => null
  } })
  app.mount({})
  try {
    const sentinel = capture.runCommandAndCapture('(exit 0)', { intent: {
      source: '(exit 0)', capture: { kind: 'sentinel', nonce: 'interrupt-sentinel', internal: false }
    } })
    assert.equal(sentinel.interrupt(), true)
    assert.equal(resumes, 1)
    sentinel.cancel()

    const markers = capture.runCommandAndCapture('echo output', { intent: {
      source: 'echo output', capture: { kind: 'markers', nonce: 'interrupt-markers', internal: false }
    } })
    assert.equal(markers.interrupt(), true)
    assert.equal(resumes, 1)
    markers.cancel()
  } finally { app.unmount() }
})

test('历史 sawMarkers 不启用捕获，原始探针验证后才缓存能力', async () => {
  const f = fixture()
  try {
    assert.equal(f.capture.agentCaptureMode(), 'sentinel')
    assert.equal(await f.capture.ensureAgentCapture(), 'markers')
    assert.equal(await f.capture.ensureAgentCapture(), 'markers')
    assert.equal(f.writes.length, 1)
    f.capture.invalidateCaptureCapability()
    assert.equal(f.capture.agentCaptureMode(), 'sentinel')
    assert.equal(await f.capture.ensureAgentCapture(), 'markers')
    assert.equal(f.writes.length, 2)
    f.reconnect()
    assert.equal(f.capture.agentCaptureMode(), 'sentinel')
  } finally { f.close() }
})

test('关闭自动加载时仅使用哨兵，开启后先加载再重新验证', async () => {
  for (const load of [false, true]) {
    const f = fixture({ markers: false, load })
    try {
      assert.equal(await f.capture.ensureAgentCapture(), load ? 'markers' : 'sentinel')
      assert.deepEqual(f.writes.map(i => i.source), load ? ['capture', 'shell-integration', 'capture'] : ['capture'])
    } finally { f.close() }
  }
})

test('探针准备期间重连不派发迟到操作，也不保留旧能力', async () => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  const f = fixture({ prepare: () => pending })
  const probing = f.capture.ensureAgentCapture()
  f.reconnect(); release()
  assert.equal(await probing, 'sentinel')
  assert.equal(f.writes.length, 0)
  assert.equal(f.capture.agentCaptureMode(), 'sentinel')
  f.close()
})

test('raw multiline transport needs live bracketed paste plus a fresh complete probe', async () => {
  for (const paste of [false, true]) {
    const f = fixture({ paste })
    try {
      assert.equal(await f.capture.ensureBracketedCapture(), false)
      assert.equal(await f.capture.ensureAgentCapture(), 'markers')
      assert.equal(await f.capture.ensureBracketedCapture(), paste)
      assert.equal(await f.capture.ensureBracketedCapture(), paste)
      assert.deepEqual(f.writes.map(i => i.source), paste ? ['capture', 'bracketed-capture'] : ['capture'])
      f.disablePaste(); assert.equal(await f.capture.ensureBracketedCapture(), false)
      f.reconnect(); assert.equal(await f.capture.ensureBracketedCapture(), false)
    } finally { f.close() }
  }
})

test('disabling paste while the native probe is prepared prevents its dispatch', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const f = fixture({ paste: true, prepare: probe => probe.kind === 'bracketed-capture' ? gate : undefined })
  try {
    await f.capture.ensureAgentCapture(); const pending = f.capture.ensureBracketedCapture()
    f.disablePaste(); release(); assert.equal(await pending, false)
    assert.deepEqual(f.writes.map(i => i.source), ['capture'])
  } finally { f.close() }
})

function internalCaptureFixture() {
  let capture, now = 0, failed
  const filter = createInternalTerminalOutputFilter({ now: () => now })
  const nonce = 'internal_file_1'
  const begin = `AI_TERM_PROBE_BEGIN_${nonce}`, end = `AI_TERM_PROBE_END_${nonce}`
  const intent = { source: 'file helper', capture: { kind: 'sentinel', nonce, internal: true }, terminalInput: `printf '${begin}'; file-helper; printf '${end}'\r` }
  const app = renderer.createApp({ setup() {
    capture = useTerminalCapture({
      getSessionId: () => 'session', getShellIntegration: () => undefined, commandExecutionReadiness: () => 'ready',
      executeCommand: () => { throw Error('native bypass') },
      dispatchIntent: (sent, fail, timeoutMs) => { failed = fail; filter.begin(sent.terminalInput, { debug: false, timeoutMs }); return true },
      finishInternalOutput: sent => filter.finish(sent.terminalInput),
    })
    return () => null
  } })
  app.mount({})
  const handle = capture.runCommandAndCapture(intent.source, { intent, internal: true })
  return { capture, filter, handle, nonce, begin, end, advance: time => { now = time }, failed: () => failed(Error('write failed')),
    push: data => { capture.ingestCaptureOutput(data); return filter.push(data) }, close: () => app.unmount() }
}

test('slow internal file output stays hidden beyond the capability probe deadline until the outer END', async () => {
  const f = internalCaptureFixture()
  try {
    assert.equal(f.push('internal command echo\r\n'), '')
    f.advance(11_000)
    assert.equal(f.push(`${f.begin}\r\n__AI_TERM_${f.nonce}B__\r\nfile contents\r\n__AI_TERM_${f.nonce}E__:0\r\n`), '')
    assert.equal((await f.handle.result).output, 'file contents')
    assert.equal(f.filter.active(), true, 'Raw capture completion must not release the outer diagnostic frame')
    assert.equal(f.push(`${f.end}\r\nprompt$ `), '\r\x1b[2Kprompt$ ')
    assert.equal(f.filter.active(), false)
  } finally { f.close() }
})

test('cancelling or failing an internal capture releases display suppression immediately', async () => {
  for (const stop of [f => f.handle.cancel(), f => f.capture.abortActiveCapture('disconnected'), f => f.failed()]) {
    const f = internalCaptureFixture()
    try {
      f.push(`${f.begin}\r\npartial internal output\r\n`)
      stop(f)
      assert.notEqual((await f.handle.result).status, 'completed')
      assert.equal(f.filter.active(), false)
      assert.equal(f.push('visible user output\r\n'), '\r\x1b[2Kvisible user output\r\n')
    } finally { f.close() }
  }
})

test('multiline marker capture accepts Bash cmdhist semicolon folding and rejects genuinely different commands', async () => {
  let armedCallback
  let cancelNotified = 0
  let capture
  const app = renderer.createApp({ setup() {
    capture = useTerminalCapture({
      getSessionId: () => 'session',
      bracketedPasteEnabled: () => true,
      getShellIntegration: () => ({
        tracker: {
          sawMarkers: true,
          armCommandCapture: (_max, cb) => {
            armedCallback = cb
            return { peekOutput: () => '', dispose() {} }
          }
        }
      }),
      commandExecutionReadiness: () => 'ready',
      executeCommand: () => { throw Error('native bypass') },
      dispatchIntent: () => true,
      onCaptureCancelled: () => { cancelNotified++ }
    })
    return () => null
  } })
  app.mount({})
  try {
    const source = "set -e\nprintf 'hello'\necho done"
    const h1 = capture.runCommandAndCapture(source, { intent: { source, capture: { kind: 'bracketed', nonce: 'n1', internal: false } } })
    armedCallback({ command: "set -e; printf 'hello'; echo done", exitCode: 0, output: 'hello\ndone', truncated: false, markerLost: false, startedAt: 1, finishedAt: 2 })
    const r1 = await h1.result
    assert.equal(r1.commandMismatch, undefined)
    assert.equal(r1.output, 'hello\ndone')

    const h2 = capture.runCommandAndCapture(source, { intent: { source, capture: { kind: 'bracketed', nonce: 'n2', internal: false } } })
    armedCallback({ command: "set -e; printf 'other'; echo done", exitCode: 0, output: 'other\ndone', truncated: false, markerLost: false, startedAt: 1, finishedAt: 2 })
    const r2 = await h2.result
    assert.equal(r2.commandMismatch, true)

    const h3 = capture.runCommandAndCapture('sleep 30', { intent: { source: 'sleep 30', capture: { kind: 'markers', nonce: 'n3', internal: false } } })
    h3.cancel()
    assert.equal((await h3.result).status, 'cancelled')
    assert.equal(cancelNotified, 1)
  } finally { app.unmount() }
})
