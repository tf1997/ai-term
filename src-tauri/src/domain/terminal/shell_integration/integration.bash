# AI Term shell integration(bash):OSC 133 语义标记。Bash 无 preexec,
# 从 Bash history 上报命令文本,避免终端重绘导致命令中的空格丢失。
case "$-" in *i*) ;; *) return 0 ;; esac
# PS0 requires Bash 4.4. Older shells must keep the sentinel fallback.
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || return 0
[ "${AI_TERM_SHELL_INTEGRATION_ACTIVE:-}" = "bash:$$" ] && return 0
[ -n "${VSCODE_SHELL_INTEGRATION:-}" ] && return 0
[[ "${PS0-}${PS1-}" == *']133;'* || "${PS0-}${PS1-}" == *']633;'* ]] && return 0
AI_TERM_SHELL_INTEGRATION_ACTIVE="bash:$$"

__ai_term_exit=0
__ai_term_history_id=''
__ai_term_history_pattern='^[[:space:]]*([0-9]+)[ *] (.*)$'

# 当前交互命令加入 history 后,history 1 会给出其原始文本和事件编号。
# 初始化编号以免把启用集成本身或旧 history 项重复记为新命令。
__ai_term_sync_history_id() {
  local history_entry
  history_entry=$(HISTTIMEFORMAT= builtin history 1)
  if [[ "$history_entry" =~ $__ai_term_history_pattern ]]; then
    __ai_term_history_id=${BASH_REMATCH[1]}
  fi
}

__ai_term_emit_history_command() {
  local history_entry history_id history_command encoded
  history_entry=$(HISTTIMEFORMAT= builtin history 1)
  if [[ ! "$history_entry" =~ $__ai_term_history_pattern ]]; then
    return
  fi

  history_id=${BASH_REMATCH[1]}
  history_command=${BASH_REMATCH[2]}
  # HISTCONTROL (例如 ignorespace/ignoredups) 可能有意不保存当前命令。
  # 事件编号未变化时不发旧命令,前端继续使用输入行捕获作为兜底。
  if [[ "$history_id" == "$__ai_term_history_id" ]]; then
    return
  fi
  __ai_term_history_id=$history_id

  encoded=$(builtin printf '%s' "$history_command" | command base64 | command tr -d '\n')
  if [ -n "$encoded" ]; then
    builtin printf '\e]633;E;%s;base64\a' "$encoded"
  fi
}

__ai_term_capture_exit() {
  __ai_term_exit=$?
  return "$__ai_term_exit"
}

__ai_term_prompt_command() {
  __ai_term_emit_history_command
  builtin printf '\e]133;D;%s\a\e]133;A\a\e]7;file://%s%s\a' "$__ai_term_exit" "${HOSTNAME:-localhost}" "$PWD"
  # 主题可能在 PROMPT_COMMAND 里重写 PS1,每个周期检查并补回 B 标记
  if [[ "$PS1" != *']133;B'* ]]; then
    PS1="${PS1}\[\e]133;B\a\]"
  fi
}

__ai_term_sync_history_id

# PS0 在读取到非空命令后、执行前展开:C 标记(空回车不触发)
PS0="${PS0}\e]133;C\a"

# 退出码最先捕获,标记输出放在既有 PROMPT_COMMAND(可能重写 PS1)之后
# Keep every entry when PROMPT_COMMAND is an array (Bash 5.1+).
if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == 'declare -a '* ]]; then
  PROMPT_COMMAND=(__ai_term_capture_exit "${PROMPT_COMMAND[@]}" __ai_term_prompt_command)
elif [ -z "${PROMPT_COMMAND:-}" ]; then
  PROMPT_COMMAND="__ai_term_capture_exit;__ai_term_prompt_command"
else
  PROMPT_COMMAND="__ai_term_capture_exit;${PROMPT_COMMAND};__ai_term_prompt_command"
fi
