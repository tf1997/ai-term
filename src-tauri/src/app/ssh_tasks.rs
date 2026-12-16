use tauri::State;

use super::events::emit_app_event;
use super::state::AppState;
use crate::domain::command_policy::ExecutionTarget;
use crate::domain::terminal::ssh_tasks::{
    SshTaskIntent, SshTaskReference, SshTaskRequest, SshTaskSnapshot, SshTaskTarget,
};

#[tauri::command]
pub async fn prepare_ssh_task(
    expected: ExecutionTarget,
    request: SshTaskRequest,
    state: State<'_, AppState>,
) -> Result<SshTaskIntent, String> {
    state
        .prepare_ssh_task(expected, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn prepare_agent_full_access_ssh_task(
    expected: ExecutionTarget,
    request: SshTaskRequest,
    ticket: String,
    state: State<'_, AppState>,
) -> Result<SshTaskIntent, String> {
    state
        .prepare_ssh_task_with_access(expected, request, Some(&ticket))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn approve_ssh_task(
    reference: SshTaskReference,
    reviewed: SshTaskRequest,
    target: SshTaskTarget,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .approve_ssh_task(&reference, &reviewed, &target)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn start_ssh_task(
    reference: SshTaskReference,
    ticket: Option<String>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<SshTaskSnapshot, String> {
    state
        .start_ssh_task_with_access(
            &reference,
            move |event| {
                emit_app_event(&app, &format!("ssh-task:{}", event.reference.id), event);
            },
            ticket.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_ssh_task(
    reference: SshTaskReference,
    state: State<'_, AppState>,
) -> Result<SshTaskSnapshot, String> {
    state
        .read_ssh_task(&reference)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn stop_observing_ssh_task(
    reference: SshTaskReference,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .stop_observing_ssh_task(&reference)
        .await
        .map_err(|e| e.to_string())
}
