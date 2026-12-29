import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/xterm'
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createInternalTerminalOutputFilter } from '../../src/domains/terminal/domain/internalTerminalOutput'
import { frameInternalProbe, isInternalTerminalCommand, wrapInternalTerminalCommand } from '../../src/domains/terminal/domain/internalTerminalCommand'
import { createSentinelScanner, wrapCommandWithSentinel } from '../../src/domains/terminal/domain/agentSentinelCapture'
import { useCommandHistory } from '../../src/domains/terminal/application/useCommandHistory'

const CLEAR_PROMPT = '\r\x1b[2K'
const prompt = 'root@server:~# '
const identity = (id = '1789443510475_1m3nzxpct') => {
  const begin = `AI_TERM_IDENT_BEGIN_${id}`, end = `AI_TERM_IDENT_END_${id}`
  const command = `printf '\\n${begin}\\n'; printf 'user='; id -un; printf '\\n${end}\\n'\n`
  const frame = `\r\n${begin}\r\nuser=root\r\nhostname=server\r\n\r\n${end}\r\n`
  return { begin, end, command, frame }
}
const feedCharacters = (filter, value) => [...value].map(character => filter.push(character)).join('')

test('real Bash wrapped probe echoes remain hidden after cancellation at every split', () => {
  const { records } = JSON.parse(readFileSync(new URL('./fixtures/internal-probe-echo.json', import.meta.url), 'utf8'))
  for (const record of records) {
    for (let split = 0; split <= record.output.length; split++) {
      const filter = createInternalTerminalOutputFilter({ now: () => 0 })
      filter.begin(record.command, { debug: false }); filter.finish(record.command)
      assert.equal(filter.push(record.output.slice(0, split)) + filter.push(record.output.slice(split)), CLEAR_PROMPT + '\r\ndebug-fixture# ', `${record.cols} columns / split ${split}`)
    }
    const debug = createInternalTerminalOutputFilter()
    debug.begin(record.command, { debug: true }); debug.finish(record.command)
    assert.equal(feedCharacters(debug, record.output), record.output)
  }
})

test('a cancelled probe hides its delayed exact command echo without hiding ordinary output', () => {
  const nonce = '5b75989450854d7f8285e5b87dfafaf3'
  const command = wrapInternalTerminalCommand(frameInternalProbe(wrapCommandWithSentinel("(printf 'AI_TERM_CAPTURE_OK\\n'; exit 7)", nonce), nonce), nonce)
  const filter = createInternalTerminalOutputFilter({ now: () => 0 })
  filter.begin(command, { debug: false })
  filter.finish(command)
  assert.equal(filter.active(), false)
  assert.equal(filter.push('ordinary status\r\n'), 'ordinary status\r\n')
  assert.equal(feedCharacters(filter, `${command}\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\nAI_TERM_CAPTURE_OK\r\nAI_TERM_PROBE_END_${nonce}\r\n${prompt}`), prompt)
})

test('timeout cleanup still hides a delayed wrapped echo at every chunk boundary', () => {
  const probe = identity('timeout_echo')
  const wrapped = wrapInternalTerminalCommand(probe.command, 'timeout_echo')
  const stream = `\x1b[?2004l${wrapped}\r\n${probe.frame}${prompt}`
  for (let split = 0; split <= stream.length; split++) {
    let time = 0
    const filter = createInternalTerminalOutputFilter({ now: () => time })
    filter.begin(probe.command, { debug: false, echo: wrapped, timeoutMs: 20 })
    time = 21
    assert.equal(filter.active(), false)
    assert.equal(filter.push(stream.slice(0, split)) + filter.push(stream.slice(split)), CLEAR_PROMPT + '\r\n' + prompt, `split ${split}`)
  }
})

test('a cancelled capture probe hides its exact late echo and frame after the short operation timeout', () => {
  let time = 0
  const nonce = 'late_capture_probe'
  const command = wrapInternalTerminalCommand(
    frameInternalProbe(wrapCommandWithSentinel("(printf 'AI_TERM_CAPTURE_OK\\n'; exit 7)", nonce), nonce),
    nonce,
  )
  const echo = command.replaceAll('\n', '\r\n')
  const output = `\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\n\r\n__AI_TERM_${nonce}B__\r\nAI_TERM_CAPTURE_OK\r\n\r\n__AI_TERM_${nonce}E__:7\r\n\r\nAI_TERM_PROBE_END_${nonce}\r\n${prompt}`
  const filter = createInternalTerminalOutputFilter({ now: () => time })
  filter.begin(command, { debug: false, echo: command, timeoutMs: 8_000 })

  time = 8_001
  filter.finish(command) // The capture's eight-second cancellation releases the active operation.
  time += 9 * 60_000 // The delayed SSH output arrives well beyond an ordinary command grace.

  assert.equal(feedCharacters(filter, `${echo}\r\n${output}`), CLEAR_PROMPT + '\r\n' + prompt)

  const expired = createInternalTerminalOutputFilter({ now: () => time })
  time = 0
  expired.begin(command, { debug: false, echo: command, timeoutMs: 8_000 })
  time = 8_001
  expired.finish(command)
  time = 8_001 + 10 * 60_000 + 1
  assert.equal(expired.push(`${echo}\r\n${output}`), `${echo}\r\n${output}`, 'probe suppression remains bounded')
})

test('a late shell integration loader echo and probe frame stay hidden for the full grace period', () => {
  const source = ['integration.bash', 'integration.zsh'].map(name => readFileSync(new URL(`../../../src-tauri/src/domain/terminal/shell_integration/${name}`, import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter(line => line.trim() && !line.trimStart().startsWith('#'))
    .join('\n'))
  const [bash, zsh] = source.map(script => Buffer.from(script).toString('base64'))
  const loader = `__ai_term_load_integration() { if [ -n "${'${BASH_VERSION-}'}" ]; then eval "$(printf '%s' '${bash}' | (base64 --decode 2>/dev/null || base64 -D 2>/dev/null))"; elif [ -n "${'${ZSH_VERSION-}'}" ]; then eval "$(printf '%s' '${zsh}' | (base64 --decode 2>/dev/null || base64 -D 2>/dev/null))"; fi; }; __ai_term_load_integration; unset -f __ai_term_load_integration`
  const nonce = 'late_shell_integration_loader'
  const command = wrapInternalTerminalCommand(frameInternalProbe(loader, nonce), nonce)
  assert.ok(command.length > 4_096)

  let time = 0
  const filter = createInternalTerminalOutputFilter({ now: () => time })
  filter.begin(command, { debug: false, echo: command, timeoutMs: 8_000 })
  time = 8_001
  filter.finish(command)
  time += 9 * 60_000
  const output = `${command}\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\nAI_TERM_CAPTURE_OK\r\nAI_TERM_PROBE_END_${nonce}\r\n${prompt}`
  assert.equal(filter.push(output), CLEAR_PROMPT + prompt)

  time += 60_001
  assert.equal(filter.push(output), output, 'matching after the grace period is visible again')
})

test('a late Zsh-redrawn capture probe hides the wrapped echo and its complete frame', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/zsh-late-probe-echo.json', import.meta.url), 'utf8'))
  assert.equal(fixture.shell, 'zsh')
  assert.ok(fixture.echo.includes('\r<'), 'fixture exercises Zsh line redraw')
  assert.ok(fixture.echo.includes('\b'), 'fixture exercises Zsh cursor restoration')

  let time = 0
  const filter = createInternalTerminalOutputFilter({ now: () => time })
  filter.begin(fixture.command, { debug: false, timeoutMs: 8_000 })
  time = 8_001
  filter.finish(fixture.command)
  time += 2_001

  const output = `\r\nAI_TERM_PROBE_BEGIN_${fixture.nonce}\r\n\r\n__AI_TERM_${fixture.nonce}B__\r\nAI_TERM_CAPTURE_OK\r\n\r\n__AI_TERM_${fixture.nonce}E__:7\r\n\r\nAI_TERM_PROBE_END_${fixture.nonce}\r\n${prompt}`
  assert.equal(filter.push(`${fixture.echo}\r\n${output}`), CLEAR_PROMPT + '\r\n' + prompt)
})

test('a late oversized Zsh-redrawn internal input hides the full echo and frame', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/zsh-late-large-internal-echo.json', import.meta.url), 'utf8'))
  const data = `printf '\\nAI_TERM_FILE_BEGIN_${fixture.nonce}\\n'; : '${'A'.repeat(fixture.payloadLength)}'; printf '\\nAI_TERM_FILE_END_${fixture.nonce}\\n'`
  const command = wrapInternalTerminalCommand(data, fixture.wrapperNonce)
  assert.ok(command.length > 16_384, 'input exceeds the exact-echo retention cap')
  assert.ok(fixture.stream.includes('\b'), 'fixture exercises Zsh cursor correction')
  assert.ok(fixture.stream.includes('\r\x1b[K'), 'fixture exercises Zsh line redraw')

  let now = 0
  const filter = createInternalTerminalOutputFilter({ now: () => now })
  filter.begin(data, { debug: false, timeoutMs: 1, echo: command })
  now = 2
  filter.finish(data)
  now = 3
  const visible = filter.push(fixture.stream)
  assert.ok(!visible.includes('AI_TERM_INTERNAL_'))
  assert.ok(!visible.includes(`AI_TERM_FILE_BEGIN_${fixture.nonce}`))
  assert.ok(!visible.includes(`AI_TERM_FILE_END_${fixture.nonce}`))
  assert.ok(visible.includes('TESTPROMPT> '))
})

test('a late multiline Zsh-redrawn transfer echo stays hidden across continuation prompts', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/zsh-late-multiline-internal-echo.json', import.meta.url), 'utf8'))
  const encoded = 'A'.repeat(fixture.payloadLength).match(new RegExp(`.{1,${fixture.chunkLength}}`, 'g')).join('\n')
  const data = `printf '\\nAI_TERM_FILE_BEGIN_${fixture.nonce}\\n'; base64 -d >/dev/null <<'EOF_${fixture.nonce}'\n${encoded}\nEOF_${fixture.nonce}\nprintf '\\nAI_TERM_FILE_END_${fixture.nonce}\\n'`
  const command = wrapInternalTerminalCommand(data, fixture.wrapperNonce)
  assert.ok(command.length > 16_384)
  assert.ok(fixture.stream.includes('\b'))
  assert.ok(fixture.stream.includes('\r\x1b[K'))

  for (const chunkSize of [fixture.stream.length, 997, 1]) {
    let now = 0
    const filter = createInternalTerminalOutputFilter({ now: () => now })
    filter.begin(data, { debug: false, timeoutMs: 1, echo: command })
    now = 2
    filter.finish(data)
    now = 3
    let visible = ''
    for (let offset = 0; offset < fixture.stream.length; offset += chunkSize)
      visible += filter.push(fixture.stream.slice(offset, offset + chunkSize))
    assert.ok(!visible.includes('AI_TERM_INTERNAL_'), `wrapper leaked at chunk size ${chunkSize}`)
    assert.ok(!visible.includes(`AI_TERM_FILE_BEGIN_${fixture.nonce}`))
    assert.ok(!visible.includes(`AI_TERM_FILE_END_${fixture.nonce}`))
    assert.ok(visible.includes('TESTPROMPT> '))
  }
})

test('similar commands stay visible while a later exact internal echo remains hidden after user input', () => {
  const probe = identity('similar_echo'), wrapped = wrapInternalTerminalCommand(probe.command, 'similar_echo')
  const filter = createInternalTerminalOutputFilter()
  filter.begin(wrapped, { debug: false }); filter.finish(wrapped)
  const different = wrapped.replace('user=', 'user input=') + '\r\n'
  assert.equal(feedCharacters(filter, different), different)
  filter.resume()
  assert.equal(feedCharacters(filter, `${wrapped}\r\n${probe.frame}${prompt}`), `\r\n${prompt}`)
})

test('a cancelled probe with no earlier echo preserves output and leaves one prompt in xterm', async () => {
  const { records } = JSON.parse(readFileSync(new URL('./fixtures/internal-probe-echo.json', import.meta.url), 'utf8'))
  for (const record of records) {
    const terminal = new xterm.Terminal({ cols: record.cols, rows: 10, allowProposedApi: true })
    const write = value => new Promise(resolve => terminal.write(value, resolve))
    try {
      await write('KEEP THIS OUTPUT\r\ndebug-fixture# ')
      const filter = createInternalTerminalOutputFilter()
      filter.begin(record.command, { debug: false }); filter.finish(record.command)
      await write(filter.push(record.output))
      const buffer = terminal.buffer.active
      const lines = Array.from({ length: buffer.length }, (_, index) => buffer.getLine(index).translateToString(true)).filter(line => line.trim())
      assert.deepEqual(lines, ['KEEP THIS OUTPUT', 'debug-fixture# '])
    } finally { terminal.dispose() }
  }
})

test('disabling debug before delayed output applies to the already-dispatched probe', () => {
  let debug = true
  const probe = identity('debug_delayed'), filter = createInternalTerminalOutputFilter({ debug: () => debug })
  filter.begin(probe.command, { debug: true })
  debug = false
  assert.equal(feedCharacters(filter, probe.command + probe.frame + prompt), CLEAR_PROMPT + prompt)
})

test('disabling debug mid-response hides the remainder without erasing visible diagnostics', () => {
  let debug = true
  const probe = identity('debug_midstream'), filter = createInternalTerminalOutputFilter({ debug: () => debug })
  filter.begin(probe.command, { debug: true })
  const first = `${probe.command}\r\n${probe.begin}\r\nuser=root`
  assert.equal(filter.push(first), first)
  debug = false
  assert.equal(feedCharacters(filter, `\r\nhidden identity\r\n${probe.end}\r\n${prompt}`), '\r\n' + prompt)
})

test('a debug toggle never repeats an already-visible undecided echo prefix', () => {
  let debug = true
  const probe = identity('debug_prefix'), filter = createInternalTerminalOutputFilter({ debug: () => debug })
  filter.begin(probe.command, { debug: true }); filter.finish(probe.command)
  assert.equal(filter.push('printf '), 'printf ')
  debug = false
  assert.equal(filter.push('ordinary text\r\n'), 'ordinary text\r\n')
})

test('showing a cancelled echo invalidates its saved prompt position before debug is disabled again', () => {
  let debug = false
  const probe = identity('late_debug_toggle'), filter = createInternalTerminalOutputFilter({ debug: () => debug })
  filter.begin(probe.command, { debug: false }); filter.finish(probe.command)
  debug = true
  assert.equal(filter.push(probe.command), probe.command)
  debug = false
  assert.equal(filter.push(`${probe.begin}\r\nbody\r\n${probe.end}\r\n${prompt}`), prompt)
})

test('Agent probe frames obey debug visibility while the capture consumer receives exit status', () => {
  const nonce = 'a1b2c3d4'
  const command = wrapInternalTerminalCommand(frameInternalProbe(wrapCommandWithSentinel('(exit 7)', nonce), nonce), nonce)
  const body = `\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\n\r\n__AI_TERM_${nonce}B__\r\n\r\n__AI_TERM_${nonce}E__:7\r\n\r\nAI_TERM_PROBE_END_${nonce}\r\n`
  const stream = command.replaceAll('\n', '\r\n') + '\r\n' + body + prompt
  for (const debug of [false, true]) {
    for (let split = 0; split <= stream.length; split++) {
      const filter = createInternalTerminalOutputFilter()
      const results = []
      const scanner = createSentinelScanner({ nonce, maxOutputChars: 256, onFinished: result => results.push(result) })
      filter.begin(command, { debug })
      const chunks = [stream.slice(0, split), stream.slice(split)]
      const visible = chunks.map(chunk => { scanner.push(chunk); return filter.push(chunk) }).join('')
      assert.equal(visible, debug ? stream : CLEAR_PROMPT + prompt, `debug=${debug} split=${split}`)
      assert.equal(results.length, 1, `capture debug=${debug} split=${split} tail=${JSON.stringify(stream.slice(split - 25, split + 25))}`)
      assert.equal(results[0].exitCode, 7)
    }
  }
})

const bash = [process.env.AI_TERM_TEST_BASH, '/bin/bash', 'D:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/bin/bash.exe'].find(path => path && existsSync(path))
for (const historySetup of ["HISTCONTROL=", "HISTCONTROL=ignoredups", "HISTCONTROL=ignorespace", "HISTCONTROL=ignoreboth", "HISTIGNORE='*AI_TERM_INTERNAL*'", 'set +o history']) {
  test(`Bash internal commands do not enter history or delete user input: ${historySetup}`, { skip: !bash }, () => {
    const command = wrapInternalTerminalCommand("cat <<'BODY'\nO'Brien $literal\nBODY\n(exit 7)", 'test_unique_1')
    const script = [
      'set -o history', 'HISTCONTROL=', 'HISTIGNORE=', 'history -c',
      'echo USER_COMMAND_KEEP', historySetup, command,
      "printf 'STATUS=%s\\n' \"$?\"",
      "printf '\\nHISTORY_BEGIN\\n'; builtin history; printf '\\nHISTORY_END\\n'", 'exit'
    ].join('\n') + '\n'
    const result = spawnSync(bash, ['--noprofile', '--norc', '-i'], {
      input: script, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, HISTFILE: '/dev/null', HISTSIZE: '1000', HISTTIMEFORMAT: '', PS1: '', PS2: '' }
    })
    assert.equal(result.status, 0, result.stderr)
    assert.ok(result.stdout.includes("O'Brien $literal"))
    assert.ok(result.stdout.includes('STATUS=7'))
    const history = result.stdout.split('\nHISTORY_BEGIN\n')[1].split('\nHISTORY_END\n')[0]
    assert.ok(history.includes('echo USER_COMMAND_KEEP'), history)
    assert.ok(!history.includes('AI_TERM_INTERNAL_test_unique_1'), history)
    assert.ok(!history.includes("O'Brien"), history)
  })
}

test('only internal dispatch forms are excluded from application history', () => {
  assert.equal(isInternalTerminalCommand(wrapInternalTerminalCommand(identity().command, 'history_test')), true)
  assert.equal(isInternalTerminalCommand(identity().command), true)
  assert.equal(isInternalTerminalCommand('echo AI_TERM_IDENT_BEGIN_user_text'), false)
  assert.equal(isInternalTerminalCommand("grep 'AI_TERM_INTERNAL_' debug.log"), false)
  assert.equal(isInternalTerminalCommand(wrapCommandWithSentinel('df -h', 'a1b2c3d4')), false)
})

test('application history filters existing probes and never saves new internal commands', async () => {
  const saved = []
  const history = useCommandHistory({
    listCommandHistory: async () => [{ id: 'old-probe', command: identity().command }, { id: 'user', command: 'uptime' }],
    saveCommandHistoryRecord: async entry => saved.push(entry)
  })
  await history.loadCommandHistoryForConnection('server')
  assert.deepEqual(history.commandHistoryForConnection('server').map(entry => entry.command), ['uptime'])
  history.recordCommandForConnection('server', { terminalId: 'term', command: wrapInternalTerminalCommand(identity().command, 'save_test') })
  assert.equal(saved.length, 0)
  history.recordCommandForConnection('server', { terminalId: 'term', command: 'df -h' })
  assert.equal(saved.length, 1)
  assert.equal(saved[0].command, 'df -h')
})

test('unregistered output and user commands containing internal marker words remain byte-for-byte visible', () => {
  const filter = createInternalTerminalOutputFilter()
  const probe = identity()
  const normal = `cat debug.log\r\n${probe.command}${probe.frame}\x1b[32m${prompt}\x1b[0m`
  assert.equal(feedCharacters(filter, normal), normal)
  assert.equal(filter.begin('echo AI_TERM_IDENT_BEGIN_unpaired\n', { debug: false }), undefined)
  assert.equal(filter.push(normal), normal)
  assert.equal(filter.active(), false)
})

test('hides the registered command echo and response, then resumes at the next prompt in the same chunk', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  assert.equal(filter.push(prompt), prompt)
  assert.equal(filter.begin(probe.command, { debug: false }), probe.begin)
  assert.equal(filter.push(probe.command.replaceAll('\n', '\r\n')), '')
  assert.equal(filter.active(), true, 'escaped END in the command echo must not finish the operation')
  assert.equal(filter.push(`${probe.frame}${prompt}ls\r\nvisible.txt\r\n${prompt}`), `${CLEAR_PROMPT}${prompt}ls\r\nvisible.txt\r\n${prompt}`)
  assert.equal(filter.active(), false)
})

test('identity output remains hidden at every possible two-chunk boundary and character by character', () => {
  const probe = identity()
  const stream = `${probe.command.replaceAll('\n', '\r\n')}${probe.frame}${prompt}`
  for (let split = 0; split <= stream.length; split++) {
    const filter = createInternalTerminalOutputFilter()
    filter.begin(probe.command, { debug: false })
    assert.equal(filter.push(stream.slice(0, split)) + filter.push(stream.slice(split)), CLEAR_PROMPT + prompt, `split ${split}`)
  }
  const filter = createInternalTerminalOutputFilter()
  filter.begin(probe.command, { debug: false })
  assert.equal(feedCharacters(filter, stream), CLEAR_PROMPT + prompt)
})

test('recognizes standalone marker lines through split ANSI, OSC, and CRLF while preserving the following prompt bytes', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  const frame = `\x1b[?2004l\r\n\x1b]0;title\x1b\\\x1b[32m${probe.begin}\x1b[0m\r\nuser=root\r\n\x1b[0m${probe.end}\t \x1b[0m\r\n`
  const coloredPrompt = `\x1b]133;A\x07\x1b[36m${prompt}\x1b[0m\x1b[?2004h`
  assert.equal(feedCharacters(filter, frame + coloredPrompt), CLEAR_PROMPT + coloredPrompt)
})

test('requires the current BEGIN before END and rejects embedded or other-operation end markers', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity(), other = identity('1789443510475_other')
  filter.begin(probe.command, { debug: false })
  assert.equal(filter.push(`${probe.end}\r\n`), '')
  assert.equal(filter.active(), true)
  assert.equal(filter.push(`${probe.begin}\r\n${other.end}\r\ncommand says ${probe.end}\r\n`), '')
  assert.equal(filter.active(), true)
  assert.equal(filter.push(`${probe.end}\r\n${prompt}`), CLEAR_PROMPT + prompt)
})

test('multiline upload echo and a heredoc END_DATA delimiter cannot prematurely end filtering', () => {
  const filter = createInternalTerminalOutputFilter()
  const begin = 'AI_TERM_FILE_BEGIN_1789443510475_2_upload', end = 'AI_TERM_FILE_END_1789443510475_2_upload'
  const command = `printf '\\n${begin}\\n'; (\nbase64 -d <<'${end}_DATA'\naGVsbG8=\n${end}_DATA\n); printf '\\nstatus=0\\n${end}\\n'\n`
  assert.equal(filter.begin(command, { debug: false }), begin)
  assert.equal(feedCharacters(filter, command.replaceAll('\n', '\r\n')), '')
  assert.equal(filter.active(), true)
  assert.equal(filter.push(`${begin}\r\n${end}_DATA\r\nstatus=0\r\n`), '')
  assert.equal(filter.active(), true)
  assert.equal(filter.push(`${end}\r\n${prompt}`), CLEAR_PROMPT + prompt)
})

test('consecutive probes each replace the existing idle prompt without printing blank lines or diagnostics', () => {
  const filter = createInternalTerminalOutputFilter()
  assert.equal(filter.push(prompt), prompt)
  for (let index = 0; index < 4; index++) {
    const probe = identity(`1789443510475_${index}`)
    filter.begin(probe.command, { debug: false })
    assert.equal(filter.push(probe.command + probe.frame), '')
    filter.finish(probe.command)
    assert.equal(filter.push(prompt), CLEAR_PROMPT + prompt)
  }
})

test('debug mode is byte-for-byte pass-through and can replace a prior hidden operation', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.push(`${probe.begin}\nuser=root\n`)
  assert.equal(filter.begin(probe.command, { debug: true }), probe.begin)
  assert.equal(feedCharacters(filter, probe.command + probe.frame + prompt), probe.command + probe.frame + prompt)
  assert.equal(filter.active(), false)
  filter.finish(probe.command)
  assert.equal(filter.push('user command\n'), 'user command\n')
})

test('failed dispatch releases immediately without clearing a prompt when no output was hidden', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  const token = filter.begin(probe.command, { debug: false })
  filter.finish(token)
  assert.equal(filter.active(), false)
  assert.equal(filter.push('ls\r\nfile.txt\r\n'), 'ls\r\nfile.txt\r\n')
})

test('protocol completion before the END line delimiter still hides its split CRLF and ANSI suffix', () => {
  const probe = identity()
  for (const suffix of ['\r\n', '\n', '\x1b[0m\r\n', '\x1b]0;diagnostic title\x1b\\\r\n', '\x1b]0;title\x07\r\n']) {
    for (let split = 0; split <= suffix.length; split++) {
      const filter = createInternalTerminalOutputFilter()
      filter.begin(probe.command, { debug: false })
      assert.equal(filter.push(`${probe.begin}\r\nuser=root\r\n${probe.end}${suffix.slice(0, split)}`), '')
      filter.finish(probe.command)
      assert.equal(filter.active(), false)
      assert.equal(feedCharacters(filter, suffix.slice(split) + prompt), CLEAR_PROMPT + prompt, `${JSON.stringify(suffix)} split ${split}`)
    }
  }
})

test('a missing END line delimiter after protocol completion cannot eat subsequent normal output', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.push(`${probe.begin}\nuser=root\n${probe.end}`)
  filter.finish(probe.command)
  assert.equal(filter.push('visible log\r\n'), CLEAR_PROMPT + 'visible log\r\n')
})

test('cancellation releases user output immediately and hides only exact known late frames', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity(), other = identity('1789443510475_public')
  filter.begin(probe.command, { debug: false })
  filter.push(`${probe.begin}\nuser=root\n`)
  filter.finish(probe.command)
  assert.equal(filter.active(), false)
  assert.equal(filter.push('^C\r\n' + prompt + 'cat public.log\r\n'), CLEAR_PROMPT + '^C\r\n' + prompt + 'cat public.log\r\n')
  assert.equal(feedCharacters(filter, other.frame), other.frame)
  assert.equal(feedCharacters(filter, probe.frame + prompt), '\r\n' + prompt)
  assert.equal(filter.active(), false)
})

test('resuming user input releases a late response and prevents another late BEGIN from hiding user output', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.push(probe.command)
  filter.finish(probe.command)
  filter.push(`${probe.begin}\r\nlate body\r\n`)
  assert.equal(filter.active(), true)
  filter.resume()
  assert.equal(filter.active(), false)
  assert.equal(filter.push('echo user\r\nuser\r\n'), 'echo user\r\nuser\r\n')
  assert.equal(filter.push(`${probe.begin}\r\nmore user output\r\n${probe.end}\r\n${prompt}`), `more user output\r\n${prompt}`)
  assert.equal(filter.active(), false)
})

test('resuming user input preserves exact late internal echoes and hides their identified frame', () => {
  const nonce = 'resumed_late_probe'
  const command = wrapInternalTerminalCommand(frameInternalProbe("printf 'AI_TERM_CAPTURE_OK\\n'", nonce), nonce)
  const filter = createInternalTerminalOutputFilter({ now: () => 0 })
  filter.begin(command, { debug: false })
  filter.finish(command)

  const userCommand = 'echo ordinary-after-cancel\r\n'
  let visible = ''
  for (const character of userCommand) {
    filter.resume()
    visible += filter.push(character)
  }
  assert.equal(visible, userCommand)

  const lateFrame = `\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\nAI_TERM_CAPTURE_OK\r\nAI_TERM_PROBE_END_${nonce}\r\n${prompt}`
  visible += filter.push(`${command.replaceAll('\n', '\r\n')}\r\n${lateFrame}`)
  assert.ok(!visible.includes('AI_TERM_INTERNAL_'))
  assert.ok(!visible.includes(`AI_TERM_PROBE_BEGIN_${nonce}`))
  assert.ok(!visible.includes('AI_TERM_CAPTURE_OK'))
  assert.ok(visible.includes(userCommand))
  assert.ok(visible.includes(prompt))
})

test('resuming flushes an undecided visible prefix and preserves its split ANSI sequence', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.finish(probe.command)
  assert.equal(filter.push('\x1b[31'), '')
  filter.resume()
  assert.equal(filter.push(''), '\x1b[31')
  assert.equal(feedCharacters(filter, 'mAI_TERM_ordinary text\x1b[0m\r\n'), 'mAI_TERM_ordinary text\x1b[0m\r\n')
})

test('a cancelled response can replace a wrapped prompt only once, including late standalone END markers', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  const restorePrefix = '\r\x1b[3A\x1b[J'
  filter.begin(probe.command, { debug: false, restorePrefix })
  filter.push(probe.command)
  filter.finish(probe.command)
  assert.equal(filter.push(probe.frame + prompt), restorePrefix + '\r\n' + prompt)
  assert.equal(filter.push(`\r\nkeep this output\r\n${probe.end}\r\n${prompt}`), `\r\nkeep this output\r\n${prompt}`)
})

test('a late response preserves preceding output in the real xterm buffer after cancelling a wrapped prompt', async () => {
  const terminal = new xterm.Terminal({ cols: 20, rows: 15, allowProposedApi: true })
  const write = data => new Promise(resolve => terminal.write(data, resolve))
  const readLines = () => {
    const buffer = terminal.buffer.active
    return Array.from({ length: buffer.length }, (_, index) => buffer.getLine(index).translateToString(true))
      .filter(line => line.trim())
  }
  try {
    const longPrompt = 'root@server:/this/is/an/extremely/long/directory/for/prompt# '
    await write(`KEEP THIS OUTPUT\r\n${longPrompt}`)
    const wrappedRows = terminal.buffer.active.cursorY - 1
    assert.ok(wrappedRows >= 2)
    const filter = createInternalTerminalOutputFilter({ now: () => 0 }), probe = identity()
    filter.begin(probe.command, { debug: false, restorePrefix: `\r\x1b[${wrappedRows}A\x1b[J` })
    assert.equal(filter.push(probe.command), '')
    filter.finish(probe.command)
    await write(filter.push(probe.frame + longPrompt))
    const after = readLines()
    assert.equal(after[0], 'KEEP THIS OUTPUT')
    assert.ok(after.slice(1).join('').includes(longPrompt.trim()))
    assert.equal(after.join('').includes(probe.begin), false)
    assert.equal(after.join('').includes(probe.end), false)
  } finally {
    terminal.dispose()
  }
})

test('typing between a completed END and its next prompt keeps exactly one prompt in xterm', async () => {
  for (const endDelimiter of ['', '\r\n']) {
    const terminal = new xterm.Terminal({ cols: 80, rows: 10, allowProposedApi: true })
    const write = data => new Promise(resolve => terminal.write(data, resolve))
    try {
      const filter = createInternalTerminalOutputFilter(), probe = identity()
      await write(prompt)
      filter.begin(probe.command, { debug: false })
      assert.equal(filter.push(`${probe.begin}\r\nuser=root\r\n${probe.end}${endDelimiter}`), '')
      filter.finish(probe.command)
      filter.resume()
      await write(filter.push((endDelimiter ? '' : '\r\n') + prompt + 'ls'))
      assert.equal(terminal.buffer.active.getLine(0).translateToString(true), prompt + 'ls')
    } finally {
      terminal.dispose()
    }
  }
})

test('late prefix lookahead preserves mismatches, marker suffixes, and their exact control bytes', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.finish(probe.command)
  const normal = `\x1b[31mAI_TERM_IDENT_BEGIN_unregistered\x1b[0m\r\n${probe.end}_DATA\r\n${probe.begin} is a documented token\r\n${prompt}`
  assert.equal(feedCharacters(filter, normal), normal)
})

test('an absent end marker stops hiding at its deadline and late matching cannot extend the grace window', () => {
  let time = 0
  const filter = createInternalTerminalOutputFilter({ now: () => time }), probe = identity()
  filter.begin(probe.command, { debug: false, timeoutMs: 20 })
  assert.equal(filter.push(probe.command + `\n${probe.begin}\nbody\n`), '')
  time = 20
  assert.equal(filter.push('normal output after timeout\r\n'), CLEAR_PROMPT + 'normal output after timeout\r\n')
  assert.equal(filter.active(), false)
  time = 30
  assert.equal(filter.push(`${probe.begin}\r\nlate body\r\n`), '')
  assert.equal(filter.active(), true)
  time = 2_020
  assert.equal(filter.push('output after bounded late frame\r\n'), 'output after bounded late frame\r\n')
  assert.equal(filter.active(), false)
  assert.equal(filter.push(probe.frame), probe.frame)
})

test('identity and transfer default deadlines recover even if BEGIN never arrives', () => {
  for (const [kind, timeout] of [['IDENT', 12_000], ['FILE', 60_000]]) {
    let time = 0
    const filter = createInternalTerminalOutputFilter({ now: () => time })
    const command = identity().command.replaceAll('IDENT', kind)
    filter.begin(command, { debug: false })
    assert.equal(filter.push('partial internal command echo'), '')
    time = timeout - 1
    assert.equal(filter.active(), true)
    time = timeout
    assert.equal(filter.active(), false)
    assert.equal(filter.push('recovered prompt$ '), CLEAR_PROMPT + 'recovered prompt$ ')
  }
})

test('large internal lines and malformed ANSI lookahead stay bounded and ordinary output recovers', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  const largeBody = 'x'.repeat(1_000_000)
  assert.equal(filter.push(`${probe.begin}\n${largeBody}\n${probe.end}\n${prompt}`), CLEAR_PROMPT + prompt)
  const ordinary = `\n\x1b]${largeBody}`
  assert.equal(filter.push(ordinary), ordinary)
  filter.reset()
  assert.equal(filter.push('new session\n'), 'new session\n')
})

test('reset clears active and late operations plus stale prompt restoration for a new terminal generation', () => {
  const filter = createInternalTerminalOutputFilter(), probe = identity()
  filter.begin(probe.command, { debug: false })
  filter.push(probe.command)
  filter.finish(probe.command)
  filter.reset()
  assert.equal(filter.active(), false)
  assert.equal(filter.push(probe.frame + prompt), probe.frame + prompt)
  filter.begin(probe.command, { debug: false })
  filter.reset()
  assert.equal(filter.push('normal$ '), 'normal$ ')
})

test('caller can restore a wrapped prompt or leave terminal positioning to its own renderer', () => {
  const probe = identity()
  for (const restorePrefix of ['\r\x1b[2K\x1b[1A\x1b[2K', '']) {
    const filter = createInternalTerminalOutputFilter()
    filter.begin(probe.command, { debug: false, restorePrefix })
    assert.equal(filter.push(probe.frame + prompt), restorePrefix + prompt)
  }
})

test('completed and cancelled probes never swallow pager CSI K or OSC 133 completion markers', () => {
  const nonce = 'pager_stall_probe'
  const probeCommand = wrapInternalTerminalCommand(
    frameInternalProbe(wrapCommandWithSentinel("(printf 'AI_TERM_CAPTURE_OK\\n'; exit 7)", nonce), nonce),
    nonce,
  )
  const probeOutput = `${probeCommand.replaceAll('\n', '\r\n')}\r\nAI_TERM_PROBE_BEGIN_${nonce}\r\nAI_TERM_CAPTURE_OK\r\nAI_TERM_PROBE_END_${nonce}\r\n`
  // Exact bytes emitted by `systemctl show` (`less -FRSXMK`) followed by subsequent command output and Bash OSC 133/633 markers.
  const pagerAndCompletion =
    '\x1b[?1h\x1b=\rResult=exit-code\x1b[m\r\nActiveState=failed\x1b[m\r\n'
    + '\r\x1b[K\x1b[?1l\x1b>'
    + 'journalctl log line\r\n'
    + '\x1b]633;E;ZWNobyBvaw==;base64\x07\x1b]133;D;0\x07\x1b]133;A\x07'
    + `${prompt}\x1b]133;B\x07`

  // 1. After a completed probe, retired must not stay armed for 60s.
  let now = 0
  const afterComplete = createInternalTerminalOutputFilter({ now: () => now })
  afterComplete.begin(probeCommand, { debug: false, timeoutMs: 8_000 })
  assert.equal(afterComplete.push(probeOutput + prompt), CLEAR_PROMPT + prompt)
  assert.equal(afterComplete.nextDeadline(), undefined)
  assert.equal(feedCharacters(afterComplete, pagerAndCompletion), pagerAndCompletion)

  // 2. Even after a cancelled/timed-out probe (with internalNonce still retired),
  // ordinary pager `\r\x1b[K` and OSC 133/633 markers must flush immediately.
  const afterCancel = createInternalTerminalOutputFilter({ now: () => now })
  afterCancel.begin(probeCommand, { debug: false, timeoutMs: 8_000 })
  now = 8_001
  afterCancel.finish(probeCommand)
  const visible = feedCharacters(afterCancel, pagerAndCompletion)
  assert.equal(visible, pagerAndCompletion)
  assert.ok(visible.includes('\x1b]133;D;0\x07'))
  assert.ok(visible.includes(prompt))

  // 3. Even with zero printable text between `\r\x1b[K` and OSC 133;D, markers flush immediately.
  const oscOnly = '\r\x1b[K\x1b[?1l\x1b>\x1b]133;D;0\x07\x1b]133;A\x07' + prompt
  assert.equal(feedCharacters(afterCancel, oscOnly), oscOnly)
})
