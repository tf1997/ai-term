//! Debug-only local HTTP + SSE IPC bridge so Chrome / CDP can talk to the
//! real Tauri Rust backend (SQLite, Keychain, PTY, SSH, SFTP, AI streaming)
//! during development and automated UI auditing on macOS/Windows/Linux.
//!
//! Strictly compiled out in release builds (`#[cfg(debug_assertions)]`) and
//! opt-in via `AI_TERM_DEV_BRIDGE=1` (bound to `127.0.0.1` with a per-run token).

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::api::ipc::{format_callback, format_callback_result, CallbackFn};
use tauri::{InvokePayload, InvokeResponse, Window, Wry};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{broadcast, oneshot};

const DEFAULT_PORT: u16 = 14201;
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 16 * 1024 * 1024;
const EVENT_CHANNEL_CAPACITY: usize = 2048;

#[cfg(target_pointer_width = "64")]
const BRIDGE_CALLBACK_BASE: usize = 0x4000_0000_0000;
#[cfg(not(target_pointer_width = "64"))]
const BRIDGE_CALLBACK_BASE: usize = 0x7000_0000;

static ACTIVE_BRIDGE: OnceLock<Arc<DevBridge>> = OnceLock::new();

#[derive(Clone, Serialize)]
struct BridgeEvent {
    event: String,
    payload: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InvokeRequest {
    cmd: String,
    #[serde(default)]
    args: Value,
    #[serde(default)]
    tauri_module: Option<String>,
}

pub struct DevBridge {
    port: u16,
    token: String,
    headless: bool,
    invoke_key: Mutex<Option<String>>,
    pending: Mutex<HashMap<usize, oneshot::Sender<Result<Value, Value>>>>,
    next_callback_id: AtomicUsize,
    events: broadcast::Sender<BridgeEvent>,
}

impl DevBridge {
    pub fn from_env() -> Option<Arc<Self>> {
        let raw = std::env::var("AI_TERM_DEV_BRIDGE").ok()?;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "0" || trimmed.eq_ignore_ascii_case("false") {
            return None;
        }
        let port = std::env::var("AI_TERM_DEV_BRIDGE_PORT")
            .ok()
            .and_then(|v| v.trim().parse::<u16>().ok())
            .or_else(|| trimmed.parse::<u16>().ok())
            .unwrap_or(DEFAULT_PORT);
        let token = std::env::var("AI_TERM_DEV_BRIDGE_TOKEN")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
        let headless = std::env::var("AI_TERM_DEV_BRIDGE_HEADLESS")
            .ok()
            .map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes"))
            .unwrap_or(false);
        let (events, _) = broadcast::channel(EVENT_CHANNEL_CAPACITY);
        let bridge = Arc::new(Self {
            port,
            token,
            headless,
            invoke_key: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            next_callback_id: AtomicUsize::new(BRIDGE_CALLBACK_BASE),
            events,
        });
        let _ = ACTIVE_BRIDGE.set(Arc::clone(&bridge));
        Some(bridge)
    }

    pub fn initialization_script(&self) -> String {
        r#"(function () {
  var sentKey = false;
  function stringifyIpc(message) {
    return JSON.stringify(message, function (_k, val) {
      return val instanceof Map ? Object.fromEntries(val) : val;
    });
  }
  Object.defineProperty(window, '__TAURI_POST_MESSAGE__', {
    value: function (message) {
      if (!sentKey && message && typeof message.__TAURI_INVOKE_KEY__ === 'string') {
        sentKey = true;
        var key = message.__TAURI_INVOKE_KEY__;
        window.ipc.postMessage(stringifyIpc({
          cmd: 'dev_bridge_register_key',
          callback: 0,
          error: 0,
          key: key,
          __TAURI_INVOKE_KEY__: key
        }));
      }
      window.ipc.postMessage(stringifyIpc(message));
    }
  });
})();"#
            .to_string()
    }

    pub fn handle_response(
        &self,
        window: Window<Wry>,
        response: InvokeResponse,
        success_callback: CallbackFn,
        error_callback: CallbackFn,
    ) {
        if success_callback.0 == 0 && error_callback.0 == 0 {
            return;
        }
        let sender = self
            .pending
            .lock()
            .ok()
            .and_then(|mut map| map.remove(&success_callback.0));
        if let Some(sender) = sender {
            let _ = sender.send(response.into_result());
            return;
        }
        let callback_string = match format_callback_result(
            response.into_result(),
            success_callback,
            error_callback,
        ) {
            Ok(s) => s,
            Err(err) => format_callback(error_callback, &err.to_string())
                .unwrap_or_else(|_| String::new()),
        };
        if !callback_string.is_empty() {
            let _ = window.eval(&callback_string);
        }
    }

    pub fn register_invoke_key(&self, key: String) {
        if let Ok(mut guard) = self.invoke_key.lock() {
            *guard = Some(key);
        }
    }

    pub fn start(self: Arc<Self>, window: Window<Wry>) {
        let port = self.port;
        let token = self.token.clone();
        tauri::async_runtime::spawn(async move {
            let addr = format!("127.0.0.1:{port}");
            let listener = match TcpListener::bind(&addr).await {
                Ok(listener) => listener,
                Err(err) => {
                    eprintln!("[ai-term dev-bridge] failed to bind {addr}: {err}");
                    return;
                }
            };
            eprintln!("[ai-term dev-bridge] listening on http://{addr}");
            eprintln!(
                "[ai-term dev-bridge] Chrome preview URL: http://127.0.0.1:5173/?devBridge=http://{addr}&devBridgeToken={token}"
            );
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let bridge = Arc::clone(&self);
                        let win = window.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = handle_connection(stream, bridge, win).await;
                        });
                    }
                    Err(err) => {
                        eprintln!("[ai-term dev-bridge] accept error: {err}");
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                }
            }
        });
    }

    async fn wait_for_invoke_key(&self) -> Option<String> {
        for _ in 0..200 {
            if let Ok(guard) = self.invoke_key.lock() {
                if let Some(key) = guard.as_ref() {
                    return Some(key.clone());
                }
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        None
    }

    async fn invoke(&self, window: Window<Wry>, req: InvokeRequest) -> Result<Value, Value> {
        let key = self
            .wait_for_invoke_key()
            .await
            .ok_or_else(|| Value::String("dev bridge invoke key not initialized yet".into()))?;
        let cb_id = self.next_callback_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self
                .pending
                .lock()
                .map_err(|_| Value::String("dev bridge lock poisoned".into()))?;
            guard.insert(cb_id, tx);
        }
        let inner = match req.args {
            Value::Null => Value::Object(serde_json::Map::new()),
            Value::Object(map) => Value::Object(map),
            other => json!({ "payload": other }),
        };
        let payload = InvokePayload {
            cmd: req.cmd,
            tauri_module: req.tauri_module,
            invoke_key: Some(key),
            callback: CallbackFn(cb_id),
            error: CallbackFn(cb_id),
            inner,
        };
        if let Err(err) = window.on_message(payload) {
            if let Ok(mut guard) = self.pending.lock() {
                guard.remove(&cb_id);
            }
            return Err(Value::String(format!("tauri on_message failed: {err}")));
        }
        rx.await
            .unwrap_or_else(|_| Err(Value::String("dev bridge response channel closed".into())))
    }
}

pub fn is_headless() -> bool {
    ACTIVE_BRIDGE.get().is_some_and(|bridge| bridge.headless)
}

pub fn broadcast_event<S: Serialize>(event: &str, payload: &S) {
    let Some(bridge) = ACTIVE_BRIDGE.get() else {
        return;
    };
    if bridge.events.receiver_count() == 0 {
        return;
    }
    if let Ok(value) = serde_json::to_value(payload) {
        let _ = bridge.events.send(BridgeEvent {
            event: event.to_string(),
            payload: value,
        });
    }
}

pub fn register_key_from_message(key: String) {
    if let Some(bridge) = ACTIVE_BRIDGE.get() {
        bridge.register_invoke_key(key);
    }
}

fn allowed_cors_origin(origin: Option<&str>) -> Option<&str> {
    let origin = origin?.trim();
    if origin.starts_with("http://127.0.0.1:")
        || origin == "http://127.0.0.1"
        || origin.starts_with("http://localhost:")
        || origin == "http://localhost"
    {
        Some(origin)
    } else {
        None
    }
}

fn extract_query_param<'a>(target: &'a str, key: &str) -> Option<&'a str> {
    let (_, query) = target.split_once('?')?;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(v);
            }
        }
    }
    None
}

async fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    origin: Option<&str>,
    body: &[u8],
) -> std::io::Result<()> {
    let mut header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
        body.len()
    );
    if let Some(origin) = allowed_cors_origin(origin) {
        header.push_str(&format!(
            "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Headers: content-type, x-ai-term-bridge-token\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nVary: Origin\r\n"
        ));
    }
    header.push_str("\r\n");
    stream.write_all(header.as_bytes()).await?;
    stream.write_all(body).await?;
    stream.flush().await
}

async fn handle_connection(
    mut stream: TcpStream,
    bridge: Arc<DevBridge>,
    window: Window<Wry>,
) -> std::io::Result<()> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Ok(());
        }
        raw.extend_from_slice(&chunk[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if raw.len() > MAX_HEADER_BYTES {
            return write_http_response(
                &mut stream,
                "431 Request Header Fields Too Large",
                "application/json",
                None,
                br#"{"ok":false,"error":"headers too large"}"#,
            )
            .await;
        }
    };

    let header_text = String::from_utf8_lossy(&raw[..header_end]);
    let mut lines = header_text.lines();
    let Some(request_line) = lines.next() else {
        return Ok(());
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");
    let path = target.split('?').next().unwrap_or("/");

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    let origin = headers.get("origin").map(String::as_str);

    if method == "OPTIONS" {
        return write_http_response(&mut stream, "204 No Content", "text/plain", origin, b"").await;
    }

    let provided_token = headers
        .get("x-ai-term-bridge-token")
        .map(String::as_str)
        .or_else(|| extract_query_param(target, "token"));
    if provided_token != Some(bridge.token.as_str()) {
        return write_http_response(
            &mut stream,
            "401 Unauthorized",
            "application/json",
            origin,
            br#"{"ok":false,"error":"invalid dev bridge token"}"#,
        )
        .await;
    }

    if method == "GET" && path == "/health" {
        let ready = bridge
            .invoke_key
            .lock()
            .ok()
            .is_some_and(|guard| guard.is_some());
        let body = serde_json::to_vec(&json!({ "ok": true, "ready": ready, "bridge": "ai-term-dev" }))
            .unwrap_or_default();
        return write_http_response(&mut stream, "200 OK", "application/json", origin, &body).await;
    }

    if method == "GET" && path == "/events" {
        let mut header = String::from(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n",
        );
        if let Some(origin) = allowed_cors_origin(origin) {
            header.push_str(&format!(
                "Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n"
            ));
        }
        header.push_str("\r\n: connected\n\n");
        stream.write_all(header.as_bytes()).await?;
        stream.flush().await?;

        let mut rx = bridge.events.subscribe();
        let mut keepalive = tokio::time::interval(Duration::from_secs(15));
        loop {
            tokio::select! {
                _ = keepalive.tick() => {
                    if stream.write_all(b": keepalive\n\n").await.is_err() {
                        break;
                    }
                    if stream.flush().await.is_err() {
                        break;
                    }
                }
                msg = rx.recv() => {
                    match msg {
                        Ok(event) => {
                            let Ok(json_line) = serde_json::to_string(&event) else { continue };
                            let frame = format!("data: {json_line}\n\n");
                            if stream.write_all(frame.as_bytes()).await.is_err() {
                                break;
                            }
                            if stream.flush().await.is_err() {
                                break;
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
            }
        }
        return Ok(());
    }

    if method == "POST" && path == "/invoke" {
        let content_length = headers
            .get("content-length")
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(0);
        if content_length > MAX_BODY_BYTES {
            return write_http_response(
                &mut stream,
                "413 Payload Too Large",
                "application/json",
                origin,
                br#"{"ok":false,"error":"payload too large"}"#,
            )
            .await;
        }
        let mut body = raw[header_end..].to_vec();
        while body.len() < content_length {
            let n = stream.read(&mut chunk).await?;
            if n == 0 {
                break;
            }
            let needed = content_length - body.len();
            body.extend_from_slice(&chunk[..n.min(needed)]);
        }
        let req: InvokeRequest = match serde_json::from_slice(&body) {
            Ok(req) => req,
            Err(err) => {
                let msg = serde_json::to_vec(&json!({ "ok": false, "error": format!("invalid json: {err}") }))
                    .unwrap_or_default();
                return write_http_response(&mut stream, "400 Bad Request", "application/json", origin, &msg)
                    .await;
            }
        };
        let response_json = match bridge.invoke(window, req).await {
            Ok(value) => json!({ "ok": true, "value": value }),
            Err(error) => json!({ "ok": false, "error": error }),
        };
        let encoded = serde_json::to_vec(&response_json).unwrap_or_default();
        return write_http_response(&mut stream, "200 OK", "application/json", origin, &encoded).await;
    }

    write_http_response(
        &mut stream,
        "404 Not Found",
        "application/json",
        origin,
        br#"{"ok":false,"error":"not found"}"#,
    )
    .await
}
