<p align="center">
  <img src="frontend/public/icon.png" width="104" height="104" alt="AI Term icon">
</p>

<h1 align="center">AI Term</h1>

<p align="center">
  <strong>An AI-powered SSH workbench for real server operations</strong><br>
  Direct SSH, bastions, WebGL terminal, controlled AI Agent, script recording, and SFTP in one focused desktop app.
</p>

<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest">Download</a>
  · <a href="#why-ai-term">Why AI Term</a>
  · <a href="#workspace-at-a-glance">Workspace</a>
  · <a href="#core-workflows">Workflows</a>
  · <a href="#build-from-source">Build from Source</a>
</p>

<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/tf1997/ai-term?display_name=tag&style=flat-square&color=10b981"></a>
  <a href="https://github.com/tf1997/ai-term/actions/workflows/release.yml"><img alt="Release build" src="https://img.shields.io/github/actions/workflow/status/tf1997/ai-term/release.yml?style=flat-square&label=release"></a>
  <a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-475060?style=flat-square"></a>
  <img alt="Tauri Vue Rust" src="https://img.shields.io/badge/Tauri%20%2B%20Vue%20%2B%20Rust-desktop-334844?style=flat-square">
</p>

<p align="center">
  <img src="docs/assets/ai-term-tour.webp" width="1200" alt="AI Term product tour captured from the current desktop interface, showing live SSH with AI Agent, script recording, SFTP file transfer, and Obsidian Dark and Pure Airy White themes">
</p>

AI Term keeps a real live terminal at the center of your server workflow. Chat and controlled Agent mode work strictly from the context you choose—diagnosing logs, inspecting and editing remote files with exact before/after diffs, drafting commands, and turning recorded operations into reviewable shell scripts. Exact command text, target hosts, and risk levels stay visible, and side-effectful execution always remains under explicit operator control.

> AI Term is under active development. Validate SSH, SFTP, and AI-assisted changes in a test environment before running them on production systems.

## Why AI Term

| Advantage | What it changes |
| --- | --- |
| **SSH-first desktop workbench** | Connections, multi-tab WebGL terminals, AI, scripts, and SFTP stay in one calm, high-density window without turning the app into a chat wrapper. |
| **Controlled AI Agent & Chat** | Attach selected output, recent snapshots, command history, and host knowledge. Follow folded work logs, inspect exact remote file diffs (`+N / -N`), and approve commands with AST-based risk checks. |
| **Readable terminal output** | Preserve raw selectable output with xterm.js 5.5 + WebGL, OSC 133 shell integration, clean internal probe filtering, quick commands, and synchronized multi-tab input. |
| **Operation recording + AI scripts** | Record commands and output from real sessions, generate editable Bash, PowerShell, CMD, or shell scripts with syntax highlighting, and catch placeholders or high-risk commands before execution. |
| **Integrated SFTP & remote editing** | Browse local and remote directories side by side, edit remote text files inline, track transfer speed and ETA, cancel active jobs, and fall back to terminal-based transfers on restricted bastions. |
| **Built for bastion environments** | Manage direct SSH, bastions, gateway domains, and interactive jump menus through one connection model with separate gateway and target credentials. |
| **Obsidian Dark & Pure Airy White** | Switch the entire shell, terminal palette, AI panel, script editor, SFTP browser, and custom dialogs with 100% layout parity across macOS, Windows, and Linux. |

## Workspace At A Glance

<p align="center">
  <img src="docs/assets/ai-term-overview.png" width="1200" alt="AI Term dual-theme showcase comparing the Layered Obsidian Slate dark theme and Pure Airy White light theme">
</p>

Captured directly from the current Vue 3.5 desktop interface in **Layered Obsidian Slate (Dark)** and **Pure Airy White (Light)**—sharing identical geometry, spacing, calm cool-slate actions, and restrained emerald accents.

## Product Tour

The animated tour at the top walks through four real workspaces captured from the current application build:

1. **SSH Terminal & AI Agent (Dark)** — Live diagnostics in xterm.js alongside folded Agent steps, exact remote file diffs, and reviewable command blocks.
2. **Script Recording + AI Workbench** — Editable syntax-highlighted shell scripts with automatic high-risk execution warnings and one-click run controls.
3. **Side-by-Side SFTP Workbench** — Local and remote directory trees with automatic server/directory detection from the active SSH session.
4. **Pure Airy White (Light Theme)** — Complete visual parity across shell chrome, terminal palette, and AI cards.

## Core Workflows

### SSH & Bastions

- Open local shells or remote SSH sessions in tabs powered by xterm.js 5.5 with WebGL rendering and OSC 133 shell integration.
- Connect to direct hosts, bastions, gateway domains, and interactive jump menus using password or SSH key authentication with separate gateway and target layers.
- Press `Ctrl+R` in an exited or failed terminal to reconnect in the same tab (connected shells keep standard history search).
- Search open terminals from the tab list, scroll crowded tab bars, switch via `Ctrl+Tab` / `Ctrl+Shift+Tab`, and drag tabs to reorder while preserving active Agents and synchronized input targets.
- Broadcast synchronized keyboard input across selected tabs with one-click stop; paused targets stay clearly marked until their prompts are ready.
- Pin frequently used commands to the quick-command bar and retain per-connection command history and workspace sessions.

### AI Assistant & Controlled Agent Mode

- Connect OpenAI-compatible endpoints, custom HTTP providers, or local Ollama-style services with configurable per-provider timeouts.
- Switch per session between **Chat** and **Agent** mode, attaching selected terminal text, recent output, command history, and per-host knowledge on demand.
- Set a default reasoning effort per model configuration and override it in each Chat or Agent session (`low`, `medium`, `high`, or `xhigh`). Sessions remember their choice; **Follow configuration** inherits the provider default, while **Service default** omits `reasoning_effort`. Explicit effort requires endpoint/model support and higher levels may increase latency and cost.
- Follow multi-step Agent tasks with folded reasoning and work logs, persistent phase and elapsed-time indicators, checkpoints, and background-running bound sessions (with an explicit terminal takeover indicator while an Agent owns a tab).
- Review remote file inspections and edits through exact before/after diffs (`+N / -N`) and task file-change summaries.
- Enforce reviewable safety through backend AST compound-command risk analysis: approve once or save **Always allow** prefix rules (manageable in **Settings > Agent**), while sensitive and high-risk commands still require explicit confirmation.
- Stop waiting on long-running commands or interrupt and continue with preserved output context; track token usage and compact long conversations automatically.

### Script Recording + AI

- Record commands and terminal output from an active operation window.
- Generate reusable scripts from recorded context, an empty draft, or an existing script in the script library.
- Edit with syntax highlighting, dirty-state tracking, rename, copy, run, and delete controls, plus a dedicated AI refinement thread bound to the active script.
- Surface TODOs, unresolved placeholders, and high-risk command warnings (`sudo`, destructive patterns) before execution.

### SFTP Workbench

- Browse local and remote directories side by side, with automatic target host and working directory detection from the active SSH terminal.
- Upload or download files and directories with size, speed, progress bar, ETA, destination details, and task cancellation.
- Read and edit remote text files directly inside the workbench.
- Support direct SFTP, gateway-aware routing, and terminal-based transfer fallbacks for restricted bastion hosts.
- [Debug mode](docs/terminal-debug-mode.md) hides internal terminal probes by default; enable it in Settings to inspect raw diagnostic traffic.

### Dark / Light Theme

Switch between **Layered Obsidian Slate** and **Pure Airy White** from the left navigation rail. Both themes share a single CSS token system and custom desktop controls (dialogs, dropdowns, and platform-tuned typography for macOS, Windows, and Linux), persisted locally across launches.

## Architecture

```mermaid
flowchart LR
    Operator[Operator] --> UI[Vue 3.5 + TypeScript DDD Workspace]
    UI --> Core[Tauri / Rust Core]
    Core --> PTY[Local PTY / Native & OpenSSH]
    Core --> SFTP[SFTP & Transfer Tasks]
    Core --> Policy[AST Command Risk Policy]
    Core --> DB[(Local SQLite & OS Keychain)]
    Core --> AI[Configured AI Provider]
    PTY --> Hosts[Local Shell / SSH Host / Bastion]
    SFTP --> Hosts
```

- **Frontend (`frontend/src/`)**: Vue 3.5, TypeScript, Vite 5, and xterm.js 5.5 organized into six strict DDD bounded domains (`ai`, `connections`, `scripts`, `settings`, `terminal`, `transfer`), shared primitives (`shared/`), and a 3-layer CSS token architecture.
- **Backend (`src-tauri/`)**: Rust + Tauri v1 handling PTY/SSH/bastion orchestration, native & OpenSSH SFTP, SQLite persistence, OS credential storage, AST command policy analysis, and AI HTTP/SSE streaming.

## Install A Release

Download the appropriate package from [GitHub Releases](https://github.com/tf1997/ai-term/releases/latest).

| Platform | Release asset |
| --- | --- |
| Windows x64 | `windows-x64-portable.zip` or `windows-x64-installer.msi` |
| Ubuntu amd64 | `ubuntu-amd64.deb` |
| macOS Intel / Apple Silicon | `macos-universal.dmg` |
| Alpine / other musl systems | `linux-x64-musl.tar.gz` |

The Linux musl package still requires the GTK and WebKitGTK runtime libraries used by Tauri.

## Build From Source

### Requirements

- Node.js 20 or newer
- Rust stable
- Tauri 1 system dependencies for your operating system
- OpenSSH client tools available in `PATH`: `ssh` and `sftp`

### Run

```bash
git clone https://github.com/tf1997/ai-term.git
cd ai-term/frontend
npm install
npm run test:ui
npm run build

cd ../src-tauri
cargo run
```

The desktop development flow loads `frontend/dist` from Tauri, so build the frontend before running `cargo run`.

For fast browser UI iteration against the **real Rust backend** (real SQLite, PTY, SSH, and SFTP over Dev Bridge):

```bash
npm --prefix frontend run dev:bridge
```

For interface-only browser preview without the Rust backend:

```bash
npm --prefix frontend run dev
```

## AI Configuration & Data Boundaries

AI Term accepts an API root such as `https://provider.example/v1` or a complete Chat Completions endpoint. You can configure the model, API key, context policy, risk policy, and per-provider request timeout.

Each AI configuration defaults to a `0` second timeout (no application timeout). A positive value bounds how long Chat and Agent streams wait for the first or next data chunk, while non-streaming requests use it as a total deadline. Streaming requests can always be stopped manually; if a stream is interrupted, received text is preserved as an incomplete reply alongside error details without executable command actions.

Connection profiles, command history, conversations, host knowledge, and scripts are stored locally. Only context explicitly selected and attached to an AI request is sent to your configured provider. Review your provider's retention and privacy policy before sending sensitive server output.

SSH passwords and AI API keys stay on your device: macOS uses Keychain, Windows uses Credential Manager, and Linux stores them locally in `ai-term.sqlite3` without requiring `secret-tool` or a desktop keyring.

## Verification

```bash
npm --prefix frontend run test:ui
npm --prefix frontend run test:architecture
npm --prefix frontend run build

cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

## Project Status

The current release is `v0.5.0`, with packaged builds for Windows, Ubuntu, macOS, and musl-based Linux.

Version tags trigger the release workflow and automatically group commits since the previous tag. Optional user-facing highlights live in `.github/release-notes/<tag>.md`. Keep versions aligned across `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `AboutDialog.vue` when cutting a release.

## Contributing

Issues and focused pull requests are welcome. When reporting a terminal or transfer problem, include the operating system, connection mode, OpenSSH version, and a sanitized reproduction path. See [AGENTS.md](AGENTS.md) for architecture boundaries, UI design tokens, and verification workflows.

If AI Term fits your workflow, star the repository and share which SSH, bastion, or SFTP workflow should be supported next.

## License

Licensed under the [Apache License 2.0](LICENSE).
