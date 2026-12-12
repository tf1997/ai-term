use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, State};
use uuid::Uuid;

use crate::app::events::{
    ai_chat_stream_event_name, emit_app_event, sftp_transfer_event_name, terminal_closed_event_name,
    terminal_data_event_name, AiChatStreamEvent, AiChatStreamEventKind, SftpTransferEvent,
    TerminalClosedEvent, TerminalDataEvent,
};
use crate::app::sftp_task::{
    requested_timeout, run_sftp_task, run_sftp_transfer_task, TransferActivity,
};
use crate::app::state::AppState;
use crate::domain::ai::agent::{
    agent_turn_with_provider_stream, AiAgentTurnRequest, AiAgentTurnResponse,
};
use crate::domain::ai::chat::{
    chat_with_provider, chat_with_provider_stream, compress_conversation_context,
    generate_script_title, generate_session_title, AiChatRequest, AiChatResponse,
    AiConversationCompactRequest, AiConversationCompactResponse, AiScriptTitleRequest,
    AiScriptTitleResponse, AiSessionTitleRequest, AiSessionTitleResponse,
};
use crate::domain::ai::config::validate_ai_config;
use crate::domain::connection::bastion::{probe_servers, BastionServerCandidate};
use crate::domain::connection::models::AiProviderConfig;
use crate::domain::connection::models::ConnectionProfile;
use crate::domain::connection::profiles::validate_profile;
use crate::domain::connection::sftp::{
    create_directory_with_cancel, delete_path_with_cancel, download_file_with_progress,
    download_path_with_progress, list_directory_with_cancel, probe_sftp_with_cancel,
    read_remote_text_file_with_cancel, save_remote_text_file_with_cancel,
    upload_file_with_progress, upload_path_with_progress, validate_sftp_profile_route,
    RemoteTextFileResponse, SftpListResponse, SftpProbeResponse, SftpProgressUpdate,
    SftpTargetOverride, SftpTransferResponse,
};
use crate::domain::filesystem::local::{
    home_directory, list_directory as list_local_directory_impl, open_path as open_local_path_impl,
    root_directories, LocalDirectoryResponse,
};
use crate::domain::terminal::local::spawn_local_terminal;
use crate::domain::terminal::shell_integration::ensure_integration_scripts;
use crate::domain::terminal::ssh::{remove_ai_term_known_host, spawn_ssh_terminal};
use crate::domain::text::Utf8StreamDecoder;
use crate::domain::workspace::{
    AgentCommandAllowlistEntry, AiConversationMessage, CommandHistoryRecord, UpdateScript,
    WorkspaceSession,
};

const SFTP_COMMAND_TIMEOUT: Duration = Duration::from_secs(45);
const SFTP_PROBE_TIMEOUT: Duration = Duration::from_secs(20);
const SFTP_TRANSFER_IDLE_TIMEOUT: Duration = Duration::from_secs(120);
const SFTP_PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Default)]
struct SftpProgressThrottle {
    last_emitted_at: Option<Instant>,
    pending: Option<SftpProgressUpdate>,
}

impl SftpProgressThrottle {
    fn push(&mut self, update: SftpProgressUpdate, now: Instant) -> Option<SftpProgressUpdate> {
        let interval_elapsed = self.last_emitted_at.map_or(true, |last_emitted_at| {
            now.saturating_duration_since(last_emitted_at) >= SFTP_PROGRESS_EMIT_INTERVAL
        });
        let should_emit = self.last_emitted_at.is_none()
            || update.transferred_bytes.is_none()
            || update.percent == Some(100)
            || interval_elapsed;

        if should_emit {
            self.pending = None;
            self.last_emitted_at = Some(now);
            Some(update)
        } else {
            self.pending = Some(update);
            None
        }
    }

    fn flush(&mut self) -> Option<SftpProgressUpdate> {
        self.pending.take()
    }
}

#[cfg(test)]
mod sftp_progress_throttle_tests {
    use std::time::{Duration, Instant};

    use super::SftpProgressThrottle;
    use crate::domain::connection::sftp::SftpProgressUpdate;

    fn update(percent: Option<u8>, transferred_bytes: Option<u64>) -> SftpProgressUpdate {
        SftpProgressUpdate {
            percent,
            text: format!("progress {percent:?}"),
            transferred_bytes,
            total_bytes: Some(100),
            bytes_per_second: None,
            remaining_seconds: None,
            eta_seconds: None,
            estimated_completion_epoch_ms: None,
            elapsed_seconds: None,
        }
    }

    #[test]
    fn emits_first_update_and_throttles_byte_progress() {
        let started = Instant::now();
        let mut throttle = SftpProgressThrottle::default();

        assert_eq!(
            throttle.push(update(Some(0), Some(0)), started),
            Some(update(Some(0), Some(0)))
        );
        assert_eq!(
            throttle.push(
                update(Some(1), Some(1)),
                started + Duration::from_millis(50)
            ),
            None
        );
        assert_eq!(
            throttle.push(
                update(Some(2), Some(2)),
                started + Duration::from_millis(100)
            ),
            Some(update(Some(2), Some(2)))
        );
    }

    #[test]
    fn emits_status_and_completion_updates_immediately() {
        let started = Instant::now();
        let mut throttle = SftpProgressThrottle::default();

        assert!(throttle.push(update(Some(0), Some(0)), started).is_some());
        assert_eq!(
            throttle.push(update(None, None), started + Duration::from_millis(10)),
            Some(update(None, None))
        );
        assert_eq!(
            throttle.push(
                update(Some(100), Some(100)),
                started + Duration::from_millis(20)
            ),
            Some(update(Some(100), Some(100)))
        );
    }

    #[test]
    fn flushes_only_the_latest_pending_update() {
        let started = Instant::now();
        let mut throttle = SftpProgressThrottle::default();

        assert!(throttle.push(update(Some(0), Some(0)), started).is_some());
        assert!(throttle
            .push(
                update(Some(1), Some(1)),
                started + Duration::from_millis(10)
            )
            .is_none());
        assert!(throttle
            .push(
                update(Some(2), Some(2)),
                started + Duration::from_millis(20)
            )
            .is_none());

        assert_eq!(throttle.flush(), Some(update(Some(2), Some(2))));
        assert_eq!(throttle.flush(), None);
    }

    #[test]
    fn completion_discards_older_pending_progress() {
        let started = Instant::now();
        let mut throttle = SftpProgressThrottle::default();

        assert!(throttle.push(update(Some(0), Some(0)), started).is_some());
        assert!(throttle
            .push(
                update(Some(50), Some(50)),
                started + Duration::from_millis(10)
            )
            .is_none());
        assert!(throttle
            .push(
                update(Some(100), Some(100)),
                started + Duration::from_millis(20)
            )
            .is_some());

        assert_eq!(throttle.flush(), None);
    }
}

#[tauri::command]
pub async fn connect_profile(
    profile_id: String,
    cols: u16,
    rows: u16,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let session_id = Uuid::new_v4().to_string();
    let profile = state
        .get_connection_profile(&profile_id)
        .await
        .map_err(|err| err.to_string())?
        .ok_or_else(|| format!("connection profile {profile_id} was not found"))?;
    validate_profile(&profile).map_err(|err| err.to_string())?;

    let output_session_id = session_id.clone();
    let closed_session_id = session_id.clone();
    let app_for_output = app.clone();
    let app_for_close = app.clone();
    let output_decoder = Arc::new(Mutex::new(Utf8StreamDecoder::default()));
    let terminal = spawn_ssh_terminal(
        &profile,
        cols,
        rows,
        move |bytes| {
            let data = output_decoder
                .lock()
                .expect("terminal UTF-8 decoder lock poisoned")
                .push(&bytes);
            if data.is_empty() {
                return;
            }
            emit_app_event(
                &app_for_output,
                &terminal_data_event_name(&output_session_id),
                TerminalDataEvent {
                    session_id: output_session_id.clone(),
                    data,
                },
            );
        },
        move || {
            emit_app_event(
                &app_for_close,
                &terminal_closed_event_name(&closed_session_id),
                TerminalClosedEvent {
                    session_id: closed_session_id.clone(),
                    reason: "eof".into(),
                },
            );
            let close_app = app_for_close.clone();
            tauri::async_runtime::spawn(async move {
                remove_terminal_session_after_exit(close_app, closed_session_id).await;
            });
        },
    )
    .map_err(|err| format!("{err:#}"))?;

    state
        .register_terminal_session(session_id.clone(), profile_id, terminal)
        .await;
    Ok(session_id)
}

#[tauri::command]
pub async fn forget_ai_term_known_host(host: String, port: Option<u16>) -> Result<usize, String> {
    remove_ai_term_known_host(&host, port.filter(|value| *value > 0).unwrap_or(22))
        .map_err(|err| format!("{err:#}"))
}

#[tauri::command]
pub async fn connect_local_terminal(
    cols: u16,
    rows: u16,
    session_id: Option<String>,
    shell_integration: Option<bool>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let session_id = session_id
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    // 注入失败(目录不可写等)不阻塞终端启动,回落到无集成模式
    let integration_dir = if shell_integration.unwrap_or(true) {
        app.path_resolver().app_config_dir().and_then(|config_dir| {
            ensure_integration_scripts(&config_dir)
                .map_err(|err| eprintln!("failed to prepare shell integration scripts: {err:#}"))
                .ok()
        })
    } else {
        None
    };
    let output_session_id = session_id.clone();
    let closed_session_id = session_id.clone();
    let app_for_output = app.clone();
    let app_for_close = app.clone();
    let output_decoder = Arc::new(Mutex::new(Utf8StreamDecoder::default()));
    let terminal = spawn_local_terminal(
        cols,
        rows,
        integration_dir.as_deref(),
        move |bytes| {
            let data = output_decoder
                .lock()
                .expect("terminal UTF-8 decoder lock poisoned")
                .push(&bytes);
            if data.is_empty() {
                return;
            }
            emit_app_event(
                &app_for_output,
                &terminal_data_event_name(&output_session_id),
                TerminalDataEvent {
                    session_id: output_session_id.clone(),
                    data,
                },
            );
        },
        move || {
            emit_app_event(
                &app_for_close,
                &terminal_closed_event_name(&closed_session_id),
                TerminalClosedEvent {
                    session_id: closed_session_id.clone(),
                    reason: "eof".into(),
                },
            );
            let close_app = app_for_close.clone();
            tauri::async_runtime::spawn(async move {
                remove_terminal_session_after_exit(close_app, closed_session_id).await;
            });
        },
    )
    .map_err(|err| err.to_string())?;

    state
        .register_terminal_session(session_id.clone(), "local".into(), Box::new(terminal))
        .await;

    Ok(session_id)
}

#[tauri::command]
pub async fn terminal_write(
    session_id: String,
    data: String,
    state: State<'_, AppState>,
    _app: tauri::AppHandle,
) -> Result<(), String> {
    let handled_by_terminal = state
        .write_terminal(&session_id, data.clone().into_bytes())
        .await
        .map_err(|err| err.to_string())?;

    if handled_by_terminal {
        return Ok(());
    }

    Err(format!(
        "session {session_id} is not attached to a terminal"
    ))
}

#[tauri::command]
pub async fn terminal_resize(
    session_id: String,
    cols: u16,
    rows: u16,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .resize_terminal(&session_id, cols, rows)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn cancel_task(task_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.cancel_task(&task_id).await)
}

async fn remove_terminal_session_after_exit(app: tauri::AppHandle, session_id: String) {
    let state = app.state::<AppState>();
    state.remove_session(&session_id).await;
}

#[tauri::command]
pub async fn terminal_session_active(
    session_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    Ok(state.has_session(&session_id).await)
}

#[tauri::command]
pub async fn disconnect_terminal(
    session_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    Ok(state.remove_session(&session_id).await)
}

#[tauri::command]
pub async fn list_connection_profiles(
    state: State<'_, AppState>,
) -> Result<Vec<ConnectionProfile>, String> {
    state
        .list_connection_profiles()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_connection_profile(
    profile: ConnectionProfile,
    state: State<'_, AppState>,
) -> Result<(), String> {
    validate_profile(&profile).map_err(|err| err.to_string())?;
    state
        .save_connection_profile(profile)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn delete_connection_profile(
    id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .delete_connection_profile(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_ai_provider_configs(
    state: State<'_, AppState>,
) -> Result<Vec<AiProviderConfig>, String> {
    state
        .list_ai_provider_configs()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn get_ai_provider_config(
    id: String,
    state: State<'_, AppState>,
) -> Result<Option<AiProviderConfig>, String> {
    state
        .get_ai_provider_config(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_ai_provider_config(
    config: AiProviderConfig,
    state: State<'_, AppState>,
) -> Result<(), String> {
    validate_ai_config(&config).map_err(|err| err.to_string())?;
    state
        .save_ai_provider_config(config)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn delete_ai_provider_config(
    id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .delete_ai_provider_config(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn chat_with_ai_provider(request: AiChatRequest) -> Result<AiChatResponse, String> {
    chat_with_provider(request)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn compress_ai_conversation(
    request: AiConversationCompactRequest,
) -> Result<AiConversationCompactResponse, String> {
    compress_conversation_context(request)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn chat_with_ai_provider_stream(
    request_id: String,
    request: AiChatRequest,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<AiChatResponse, String> {
    let event_name = ai_chat_stream_event_name(&request_id);
    let chunk_request_id = request_id.clone();
    let chunk_app = app.clone();
    let chunk_event_name = event_name.clone();
    let cancel_token = state.register_task(request_id.clone()).await;

    let result = chat_with_provider_stream(
        request,
        move |delta| {
            emit_app_event(
                &chunk_app,
                &chunk_event_name,
                AiChatStreamEvent {
                    request_id: chunk_request_id.clone(),
                    kind: AiChatStreamEventKind::Chunk,
                    delta,
                    error: None,
                    context_compressed: None,
                    context_chars: None,
                    history_count: None,
                },
            );
        },
        {
            let reasoning_request_id = request_id.clone();
            let reasoning_app = app.clone();
            let reasoning_event_name = event_name.clone();
            move |delta| {
                emit_app_event(
                    &reasoning_app,
                    &reasoning_event_name,
                    AiChatStreamEvent {
                        request_id: reasoning_request_id.clone(),
                        kind: AiChatStreamEventKind::Reasoning,
                        delta,
                        error: None,
                        context_compressed: None,
                        context_chars: None,
                        history_count: None,
                    },
                );
            }
        },
        Some(&cancel_token),
    )
    .await;
    state.finish_task(&request_id).await;

    match result {
        Ok(response) => {
            emit_app_event(
                &app,
                &event_name,
                AiChatStreamEvent {
                    request_id,
                    kind: AiChatStreamEventKind::Done,
                    delta: String::new(),
                    error: None,
                    context_compressed: Some(response.context_compressed),
                    context_chars: Some(response.context_chars),
                    history_count: Some(response.history_count),
                },
            );
            Ok(response)
        }
        Err(error) => {
            let message = format!("{error:#}");
            emit_app_event(
                &app,
                &event_name,
                AiChatStreamEvent {
                    request_id,
                    kind: AiChatStreamEventKind::Error,
                    delta: String::new(),
                    error: Some(message.clone()),
                    context_compressed: None,
                    context_chars: None,
                    history_count: None,
                },
            );
            Err(message)
        }
    }
}

#[tauri::command]
pub async fn ai_agent_turn_stream(
    request_id: String,
    request: AiAgentTurnRequest,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<AiAgentTurnResponse, String> {
    let event_name = ai_chat_stream_event_name(&request_id);
    let chunk_request_id = request_id.clone();
    let chunk_app = app.clone();
    let chunk_event_name = event_name.clone();
    let cancel_token = state.register_task(request_id.clone()).await;

    let result = agent_turn_with_provider_stream(
        request,
        move |delta| {
            emit_app_event(
                &chunk_app,
                &chunk_event_name,
                AiChatStreamEvent {
                    request_id: chunk_request_id.clone(),
                    kind: AiChatStreamEventKind::Chunk,
                    delta,
                    error: None,
                    context_compressed: None,
                    context_chars: None,
                    history_count: None,
                },
            );
        },
        {
            let reasoning_request_id = request_id.clone();
            let reasoning_app = app.clone();
            let reasoning_event_name = event_name.clone();
            move |delta| {
                emit_app_event(
                    &reasoning_app,
                    &reasoning_event_name,
                    AiChatStreamEvent {
                        request_id: reasoning_request_id.clone(),
                        kind: AiChatStreamEventKind::Reasoning,
                        delta,
                        error: None,
                        context_compressed: None,
                        context_chars: None,
                        history_count: None,
                    },
                );
            }
        },
        Some(&cancel_token),
    )
    .await;
    state.finish_task(&request_id).await;

    match result {
        Ok(response) => {
            emit_app_event(
                &app,
                &event_name,
                AiChatStreamEvent {
                    request_id,
                    kind: AiChatStreamEventKind::Done,
                    delta: String::new(),
                    error: None,
                    context_compressed: Some(response.context_compressed),
                    context_chars: Some(response.context_chars),
                    history_count: None,
                },
            );
            Ok(response)
        }
        Err(error) => {
            let message = format!("{error:#}");
            emit_app_event(
                &app,
                &event_name,
                AiChatStreamEvent {
                    request_id,
                    kind: AiChatStreamEventKind::Error,
                    delta: String::new(),
                    error: Some(message.clone()),
                    context_compressed: None,
                    context_chars: None,
                    history_count: None,
                },
            );
            Err(message)
        }
    }
}

#[tauri::command]
pub async fn list_agent_command_allowlist(
    state: State<'_, AppState>,
) -> Result<Vec<AgentCommandAllowlistEntry>, String> {
    state
        .list_agent_command_allowlist()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_agent_command_allowlist_entry(
    pattern: String,
    source_command: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_agent_command_allowlist_entry(&pattern, &source_command)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_agent_command_allowlist_entries(
    patterns: Vec<String>,
    source_command: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_agent_command_allowlist_entries(&patterns, &source_command)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn delete_agent_command_allowlist_entry(
    pattern: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .delete_agent_command_allowlist_entry(&pattern)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn touch_agent_command_allowlist_entry(
    pattern: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .touch_agent_command_allowlist_entry(&pattern)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn generate_ai_session_title(
    request: AiSessionTitleRequest,
) -> Result<AiSessionTitleResponse, String> {
    generate_session_title(request)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn generate_ai_script_title(
    request: AiScriptTitleRequest,
) -> Result<AiScriptTitleResponse, String> {
    generate_script_title(request)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_command_history_record(
    record: CommandHistoryRecord,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_command_history_record(record)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_workspace_session(
    session: WorkspaceSession,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_workspace_session(session)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_workspace_sessions(
    state: State<'_, AppState>,
) -> Result<Vec<WorkspaceSession>, String> {
    state
        .list_workspace_sessions()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn delete_workspace_session(
    id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .delete_workspace_session(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_command_history(
    connection_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<CommandHistoryRecord>, String> {
    state
        .list_command_history(&connection_id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_ai_conversation_message(
    message: AiConversationMessage,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_ai_conversation_message(message)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_ai_conversation_messages(
    workspace_session_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<AiConversationMessage>, String> {
    state
        .list_ai_conversation_messages(&workspace_session_id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_update_script(
    script: UpdateScript,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .save_update_script(script)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_update_scripts(state: State<'_, AppState>) -> Result<Vec<UpdateScript>, String> {
    state
        .list_update_scripts()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn get_update_script(
    id: String,
    state: State<'_, AppState>,
) -> Result<Option<UpdateScript>, String> {
    state
        .get_update_script(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn delete_update_script(id: String, state: State<'_, AppState>) -> Result<bool, String> {
    state
        .delete_update_script(&id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn local_home_directory() -> Result<String, String> {
    home_directory().map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn local_list_roots() -> Vec<String> {
    root_directories()
}

#[tauri::command]
pub async fn local_list_directory(path: String) -> Result<LocalDirectoryResponse, String> {
    tokio::task::spawn_blocking(move || list_local_directory_impl(&path))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn local_open_path(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || open_local_path_impl(&path))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn sftp_list_directory(
    connection_id: String,
    path: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<SftpListResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_COMMAND_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            list_directory_with_cancel(&profile, &path, &target_override, Some(&token))
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_probe(
    connection_id: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<SftpProbeResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_PROBE_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            Ok(probe_sftp_with_cancel(
                &profile,
                &target_override,
                Some(&token),
            ))
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_create_directory(
    connection_id: String,
    path: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_COMMAND_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            create_directory_with_cancel(&profile, &path, &target_override, Some(&token))
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_delete_path(
    connection_id: String,
    path: String,
    is_dir: bool,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_COMMAND_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            delete_path_with_cancel(&profile, &path, is_dir, &target_override, Some(&token))
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_upload_file(
    connection_id: String,
    local_path: String,
    remote_dir: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    let progress_task_id = task_id.clone();
    run_sftp_transfer_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_TRANSFER_IDLE_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token, activity| {
            with_sftp_progress(app, progress_task_id, activity, |progress| {
                upload_file_with_progress(
                    &profile,
                    &local_path,
                    &remote_dir,
                    &target_override,
                    Some(&token),
                    progress,
                )
            })
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_upload_path(
    connection_id: String,
    local_path: String,
    remote_dir: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    let progress_task_id = task_id.clone();
    run_sftp_transfer_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_TRANSFER_IDLE_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token, activity| {
            with_sftp_progress(app, progress_task_id, activity, |progress| {
                upload_path_with_progress(
                    &profile,
                    &local_path,
                    &remote_dir,
                    &target_override,
                    Some(&token),
                    progress,
                )
            })
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_download_file(
    connection_id: String,
    remote_path: String,
    local_path: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    let progress_task_id = task_id.clone();
    run_sftp_transfer_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_TRANSFER_IDLE_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token, activity| {
            with_sftp_progress(app, progress_task_id, activity, |progress| {
                download_file_with_progress(
                    &profile,
                    &remote_path,
                    &local_path,
                    &target_override,
                    Some(&token),
                    progress,
                )
            })
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_download_path(
    connection_id: String,
    remote_path: String,
    local_dir: String,
    is_dir: bool,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<SftpTransferResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    let progress_task_id = task_id.clone();
    run_sftp_transfer_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_TRANSFER_IDLE_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token, activity| {
            with_sftp_progress(app, progress_task_id, activity, |progress| {
                download_path_with_progress(
                    &profile,
                    &remote_path,
                    &local_dir,
                    is_dir,
                    &target_override,
                    Some(&token),
                    progress,
                )
            })
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_read_text_file(
    connection_id: String,
    remote_path: String,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<RemoteTextFileResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_COMMAND_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            read_remote_text_file_with_cancel(
                &profile,
                &remote_path,
                &target_override,
                Some(&token),
            )
        },
    )
    .await
}

#[tauri::command]
pub async fn sftp_save_text_file(
    connection_id: String,
    remote_path: String,
    content: String,
    expected_revision: String,
    force: bool,
    target_host: Option<String>,
    target_username: Option<String>,
    task_id: Option<String>,
    profile_route: Option<String>,
    timeout_ms: Option<u64>,
    state: State<'_, AppState>,
) -> Result<RemoteTextFileResponse, String> {
    let target_override = SftpTargetOverride {
        host: target_host,
        username: target_username,
    };
    run_sftp_task(
        &state,
        task_id,
        requested_timeout(timeout_ms, SFTP_COMMAND_TIMEOUT),
        sftp_profile_for_route(&connection_id, &state, profile_route.as_deref()),
        move |profile, token| {
            save_remote_text_file_with_cancel(
                &profile,
                &remote_path,
                &content,
                &expected_revision,
                force,
                &target_override,
                Some(&token),
            )
        },
    )
    .await
}

#[tauri::command]
pub async fn probe_bastion_servers(
    connection_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<BastionServerCandidate>, String> {
    let profile = sftp_profile(&connection_id, &state).await?;
    tokio::task::spawn_blocking(move || probe_servers(&profile))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())
}

fn with_sftp_progress<T, F>(
    app: tauri::AppHandle,
    task_id: Option<String>,
    activity: TransferActivity,
    action: F,
) -> anyhow::Result<T>
where
    F: FnOnce(Option<&mut dyn FnMut(SftpProgressUpdate)>) -> anyhow::Result<T>,
{
    if let Some(task_id) = task_id {
        let event_name = sftp_transfer_event_name(&task_id);
        let mut throttle = SftpProgressThrottle::default();
        let emit = |update: SftpProgressUpdate| {
            emit_app_event(
                &app,
                &event_name,
                SftpTransferEvent {
                    task_id: task_id.clone(),
                    percent: update.percent,
                    text: update.text,
                    transferred_bytes: update.transferred_bytes,
                    total_bytes: update.total_bytes,
                    bytes_per_second: update.bytes_per_second,
                    remaining_seconds: update.remaining_seconds,
                    eta_seconds: update.eta_seconds,
                    estimated_completion_epoch_ms: update.estimated_completion_epoch_ms,
                    elapsed_seconds: update.elapsed_seconds,
                },
            );
        };
        let mut callback = |update: SftpProgressUpdate| {
            activity.touch();
            if let Some(update) = throttle.push(update, Instant::now()) {
                emit(update);
            }
        };
        let result = action(Some(&mut callback));
        drop(callback);
        if let Some(update) = throttle.flush() {
            emit(update);
        }
        result
    } else {
        action(Some(&mut |_| activity.touch()))
    }
}
async fn sftp_profile_for_route(
    connection_id: &str,
    state: &AppState,
    expected_route: Option<&str>,
) -> Result<ConnectionProfile, String> {
    let profile = sftp_profile(connection_id, state).await?;
    validate_sftp_profile_route(&profile, expected_route).map_err(|error| error.to_string())?;
    Ok(profile)
}

async fn sftp_profile(connection_id: &str, state: &AppState) -> Result<ConnectionProfile, String> {
    if connection_id == "local" {
        return Err("SFTP requires a remote connection profile".into());
    }

    let profile = state
        .get_connection_profile(connection_id)
        .await
        .map_err(|err| err.to_string())?
        .ok_or_else(|| format!("connection profile {connection_id} was not found"))?;
    validate_profile(&profile).map_err(|err| err.to_string())?;
    Ok(profile)
}

#[cfg(test)]
mod sftp_route_binding_tests {
    use super::*;
    use crate::domain::connection::models::{
        AuthEndpoint, AuthMode, ConnectionRole, FileTransferMode, JumpMode,
    };
    use crate::domain::connection::sftp::sftp_profile_route;
    use crate::domain::storage::sqlite::SqliteConfigStore;

    #[tokio::test]
    async fn editing_the_saved_route_rejects_a_queued_write_before_its_worker_starts() {
        let state = AppState::with_profile_store(SqliteConfigStore::new(":memory:"));
        let endpoint = AuthEndpoint {
            host: "127.0.0.1".into(),
            port: Some(22),
            username: "fixture".into(),
            auth_mode: AuthMode::Auto,
            credential_ref: None,
            password: None,
        };
        let mut profile = ConnectionProfile {
            id: "queued-route".into(),
            name: "fixture".into(),
            connection_role: ConnectionRole::Direct,
            gateway: endpoint.clone(),
            target: endpoint,
            jump_mode: JumpMode::Direct,
            menu_profile_id: String::new(),
            file_transfer_mode: FileTransferMode::SftpDirect,
            shell_integration: true,
        };
        state
            .save_connection_profile(profile.clone())
            .await
            .unwrap();
        let captured_route = sftp_profile_route(&profile);
        profile.target.port = Some(2022);
        profile.gateway.host = "changed-gateway.invalid".into();
        state.save_connection_profile(profile).await.unwrap();

        let result = run_sftp_task(
            &state,
            Some("queued-write".into()),
            Duration::from_secs(1),
            sftp_profile_for_route("queued-route", &state, Some(&captured_route)),
            |_, _| -> anyhow::Result<()> {
                panic!("a changed route must never reach the SFTP worker")
            },
        )
        .await;
        assert!(result.unwrap_err().starts_with("SFTP_TARGET_CHANGED:"));
        assert_eq!(state.active_task_count(), 0);
    }
}
