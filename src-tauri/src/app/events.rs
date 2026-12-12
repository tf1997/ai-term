use serde::Serialize;
use tauri::Manager;

pub const TERMINAL_DATA: &str = "terminal:data";

pub fn emit_app_event<S: Serialize + Clone>(app: &tauri::AppHandle, event: &str, payload: S) {
    #[cfg(debug_assertions)]
    super::dev_bridge::broadcast_event(event, &payload);
    let _ = app.emit_all(event, payload);
}
pub const TERMINAL_CLOSED: &str = "terminal:closed";
pub const AI_CHAT_STREAM: &str = "ai-chat:stream";
pub const SFTP_TRANSFER: &str = "sftp:transfer";

pub fn terminal_data_event_name(session_id: &str) -> String {
    format!("{TERMINAL_DATA}:{session_id}")
}

pub fn terminal_closed_event_name(session_id: &str) -> String {
    format!("{TERMINAL_CLOSED}:{session_id}")
}

pub fn ai_chat_stream_event_name(request_id: &str) -> String {
    format!("{AI_CHAT_STREAM}:{request_id}")
}

pub fn sftp_transfer_event_name(task_id: &str) -> String {
    format!("{SFTP_TRANSFER}:{task_id}")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalDataEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalClosedEvent {
    pub session_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatStreamEvent {
    pub request_id: String,
    pub kind: AiChatStreamEventKind,
    pub delta: String,
    pub error: Option<String>,
    pub context_compressed: Option<bool>,
    pub context_chars: Option<usize>,
    pub history_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AiChatStreamEventKind {
    Chunk,
    Reasoning,
    Done,
    Error,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpTransferEvent {
    pub task_id: String,
    pub percent: Option<u8>,
    pub text: String,
    pub transferred_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub bytes_per_second: Option<u64>,
    pub remaining_seconds: Option<u64>,
    pub eta_seconds: Option<u64>,
    pub estimated_completion_epoch_ms: Option<u64>,
    pub elapsed_seconds: Option<u64>,
}
