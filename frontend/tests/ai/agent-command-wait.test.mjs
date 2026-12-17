import assert from 'node:assert/strict'
import test from 'node:test'
import { commandWaitHint } from '../../src/domains/ai/domain/agentCommandWait'

test('提示持续监听，区分有限读取和引号中的示例', () => {
  for (const command of ['tail -f app.log', 'tail -F app.log', 'tail --follow=name app.log', 'journalctl -f', 'docker logs --follow app', 'kubectl logs -f app', 'LANG=C LC_ALL=C /usr/bin/tail -f app.log']) {
    assert.match(commandWaitHint(command), /持续监听/, command)
  }
  for (const command of ['tail -n 100 app.log', 'tail -- -f', "echo 'tail -f app.log'", 'ls || true', 'sleep 10']) {
    assert.equal(commandWaitHint(command), '', command)
  }
})

test('交互式工具提示尊重 Agent 接管期间的终端输入锁', () => {
  for (const command of ['less /var/log/app.log', 'man ssh', 'read -p "Password: " value', 'sudo systemctl restart nginx', 'ssh user@host']) {
    assert.match(commandWaitHint(command), /Agent 接管期间终端输入暂时锁定/, command)
    assert.match(commandWaitHint(command), /中断并继续/, command)
  }
  for (const command of ['sudo -n systemctl status nginx', 'sudo --non-interactive systemctl status nginx']) {
    assert.equal(commandWaitHint(command), '', command)
  }
})
