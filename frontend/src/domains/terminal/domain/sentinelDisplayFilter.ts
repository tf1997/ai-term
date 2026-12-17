/** Presentation only. Raw capture must receive the original stream first. */
export function createSentinelDisplayFilter({ now = Date.now }: { now?: () => number } = {}) {
  let operation: { begin: string; end: string; input: string; source: string; deadline: number; started: boolean } | undefined
  let releasedMarkers: { begin: string; end: string; deadline: number; phase: 'begin' | 'end'; line: string; passthrough: boolean } | undefined
  let pending = ''
  let prelude = ''
  let ordinary = false
  let redrawnEcho = false
  // Readline may pad a wrapped echo's last terminal cell as ` \r` before
  // continuing on the next row. Remove that single padding space for matching;
  // preserve any preceding real space from the original command.
  const stripAnsi = (value: string) => value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  const plain = (value: string) => stripAnsi(value).replace(/ \r(?=[\s\S])/g, '\r').replace(/\r/g, '')

  // Zsh can redraw a long command with cursor edits instead of echoing it once.
  // Only accept this fallback when the complete registered input is present in
  // order, starts at the beginning of the echo, and ends at its last printable
  // character. The random sentinel nonce is part of that exact input.
  function isRedrawnEcho(candidate: string, expected: string) {
    if (!/[\x08\x7f]/.test(candidate) && !/\r\x1b\[[0-?]*K/.test(candidate)) return false
    const actual = stripAnsi(candidate).replace(/[\x00-\x1f\x7f]/g, '').trim()
    const target = plain(expected).replace(/[\x00-\x1f\x7f]/g, '').trim()
    if (!target || actual.length < target.length || actual.length - target.length > Math.max(64, target.length * 0.5)) return false
    let index = 0
    let first = -1
    let last = -1
    for (let offset = 0; offset < actual.length && index < target.length; offset += 1) {
      if (actual[offset] !== target[index]) continue
      if (first < 0) first = offset
      last = offset
      index += 1
    }
    return index === target.length && first <= 8 && last === actual.length - 1
  }

  function flush() {
    const value = (releasedMarkers?.line ?? '') + prelude + pending
    operation = undefined; prelude = ''; pending = ''; ordinary = false; redrawnEcho = false
    releasedMarkers = undefined
    return value
  }
  function filterReleasedMarkers(chunk: string) {
    const markers = releasedMarkers
    if (!markers) return chunk
    if (now() > markers.deadline) {
      const pending = markers.line
      releasedMarkers = undefined
      return pending + chunk
    }
    let visible = ''
    for (const character of chunk) {
      if (markers.passthrough) {
        visible += character
        if (character === '\n') markers.passthrough = false
        continue
      }
      markers.line += character
      if (character === '\n') {
        const line = markers.line.replace(/\r?\n$/, '')
        if (markers.phase === 'begin' && line === markers.begin) {
          markers.phase = 'end'
          markers.line = ''
          continue
        }
        if (markers.phase === 'end' && line.startsWith(markers.end) && /^-?\d+$/.test(line.slice(markers.end.length))) {
          markers.line = ''
          releasedMarkers = undefined
          continue
        }
        visible += markers.line
        markers.line = ''
        continue
      }
      const candidate = markers.line.replace(/\r$/, '')
      const isMarkerPrefix = markers.phase === 'begin'
        ? markers.begin.startsWith(candidate)
        : markers.end.startsWith(candidate) || (candidate.startsWith(markers.end) && /^-?\d*$/.test(candidate.slice(markers.end.length)))
      if (!isMarkerPrefix) {
        visible += markers.line
        markers.line = ''
        markers.passthrough = true
      }
    }
    return visible
  }
  return {
    begin(nonce: string, input: string, source: string, debug: boolean) {
      const remaining = flush()
      releasedMarkers = undefined
      if (!debug && /^[a-zA-Z0-9_]{1,80}$/.test(nonce)) {
        operation = { begin: `__AI_TERM_${nonce}B__`, end: `__AI_TERM_${nonce}E__:`, input, source, deadline: now() + 65_000, started: false }
      }
      return remaining
    },
    push(chunk: string): string {
      if (releasedMarkers) return filterReleasedMarkers(chunk)
      if (!operation) return chunk
      if (now() > operation.deadline) return flush() + chunk
      let visible = ''
      for (const char of chunk) {
        if (!operation) { visible += char; continue }
        if (ordinary) {
          visible += char
          if (char === '\n') ordinary = false
          continue
        }
        pending += char
        if (char === '\b' || char === '\x7f' || (char === '<' && pending.endsWith('\r<'))) redrawnEcho = true
        else if (char === 'K' && /\x1b\[[0-?]*K$/.test(pending.slice(-64))) redrawnEcho = true
        if (char === '\n') {
          const line = pending.replace(/\r?\n$/, '')
          if (!operation.started && line === operation.begin) {
            // Replace only the registered command echo, including a verified
            // Zsh redraw. Unknown output stays visible while capture is active.
            visible += (plain(prelude).trim() === plain(operation.input).trim() || isRedrawnEcho(prelude, operation.input))
              ? operation.source.replace(/\r?\n/g, '\r\n') + '\r\n'
              : prelude
            prelude = ''; pending = ''; operation.started = true
          } else if (operation.started && line.startsWith(operation.end) && /^-?\d+$/.test(line.slice(operation.end.length))) {
            pending = ''; operation = undefined
          } else if (!operation.started) {
            prelude += pending; pending = ''
            if (prelude.length > 262_144) { visible += prelude; prelude = '' }
          } else { visible += pending; pending = '' }
        } else if (operation.started) {
          const candidate = pending.replace(/\r$/, '')
          if (!operation.end.startsWith(candidate) && !(candidate.startsWith(operation.end) && /^-?\d*$/.test(candidate.slice(operation.end.length)))) {
            visible += pending; pending = ''; ordinary = true
          }
        } else {
          if (redrawnEcho) {
            const buffered = prelude + pending
            const hasLifecycleOsc = (char === '\x07' || char === '\\' || char === '\x9c')
              && /\x1b\](?:133|633);/.test(buffered.slice(-256))
            const partialControl = pending.endsWith('\x1b') || /\x1b\[[0-?]*[ -/]*$/.test(pending.slice(-32))
            if (hasLifecycleOsc || buffered.length > 262_144) {
              visible += buffered; prelude = ''; pending = ''; redrawnEcho = false
              if (!hasLifecycleOsc) ordinary = true
              continue
            }
            if (!partialControl) {
              const cleaned = stripAnsi(buffered).replace(/[^\x08]\x08/g, '').replace(/[\x00-\x1f\x7f]/g, '').trimStart()
              const target = plain(operation.input).trim()
              const couldBeEcho = !cleaned
                || target.startsWith(cleaned.slice(0, 16))
                || cleaned.startsWith(target.slice(0, 16))
                || cleaned.includes('__AI_TERM_')
              if (!couldBeEcho) {
                visible += buffered; prelude = ''; pending = ''; redrawnEcho = false; ordinary = true
              }
            }
            continue
          }
          const candidate = plain(prelude + pending).trimStart()
          const expected = plain(operation.input).trim()
          const possibleEcho = expected.startsWith(candidate)
            || (candidate.endsWith(' ') && expected.startsWith(candidate.slice(0, -1)))
            || (candidate.startsWith(expected) && !candidate.slice(expected.length).trim())
          const possibleControlPrefix = pending.endsWith('\x1b') || /\x1b\[[0-?]*[ -/]*$/.test(pending.slice(-32))
          if ((!possibleEcho && !operation.begin.startsWith(pending.replace(/\r$/, '')) && !possibleControlPrefix) || pending.length > 262_144) {
            visible += prelude + pending; prelude = ''; pending = ''; ordinary = true
          }
        }
      }
      return visible
    },
    releasePending() {
      let value = prelude + pending
      let line = ''
      let phase: 'begin' | 'end' = operation?.started ? 'end' : 'begin'
      if (operation) {
        const expected = plain(operation.input).trim()
        const actual = plain(value).trim()
        if (!operation.started && (actual === expected || isRedrawnEcho(value, operation.input))) {
          value = `${operation.source}\r\n`
        }
        const lastNewline = value.lastIndexOf('\n')
        const trailingLine = value.slice(lastNewline + 1)
        const candidate = stripAnsi(trailingLine).replace(/\r$/, '')
        const marker = phase === 'begin' ? operation.begin : operation.end
        const markerPrefix = phase === 'begin'
          ? marker.startsWith(candidate)
          : marker.startsWith(candidate) || (candidate.startsWith(marker) && /^-?\d*$/.test(candidate.slice(marker.length)))
        if (candidate && markerPrefix) {
          line = trailingLine
          value = value.slice(0, lastNewline + 1)
        }
      }
      releasedMarkers = operation ? { begin: operation.begin, end: operation.end, deadline: operation.deadline, phase, line, passthrough: false } : undefined
      operation = undefined
      prelude = ''
      pending = ''
      ordinary = false
      redrawnEcho = false
      return value
    },
    // Cancellation restores unclassified text; it never hides subsequent output.
    resume: flush,
    reset() { flush() },
  }
}
