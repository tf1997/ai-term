<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-hero-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-hero-light.svg">
      <img src="docs/assets/readme-hero-dark.svg" width="1200" alt="AI Term — An AI-powered SSH workbench for real server operations">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/tf1997/ai-term?display_name=tag&style=flat-square&label=release&labelColor=0d1015&color=10b981"></a>
  <a href="https://github.com/tf1997/ai-term/actions/workflows/release.yml"><img alt="Release workflow" src="https://img.shields.io/github/actions/workflow/status/tf1997/ai-term/release.yml?style=flat-square&label=build&labelColor=0d1015&color=334844"></a>
  <a href="https://github.com/tf1997/ai-term/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/tf1997/ai-term?style=flat-square&label=stars&labelColor=0d1015&color=333c4d"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-475060?style=flat-square&labelColor=0d1015">
  <img alt="Tech stack" src="https://img.shields.io/badge/stack-Rust%20%C2%B7%20Tauri%20%C2%B7%20Vue%203.5%20%C2%B7%20xterm.js-334844?style=flat-square&labelColor=0d1015">
  <a href="LICENSE"><img alt="Apache 2.0 License" src="https://img.shields.io/badge/license-Apache--2.0-475060?style=flat-square&labelColor=0d1015"></a>
</p>

<p align="center">
  <b>English</b>
  &nbsp;|&nbsp;
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="#install"><b>Download</b></a>
  &nbsp;&middot;&nbsp;
  <a href="#live-product-tour">Live Tour</a>
  &nbsp;&middot;&nbsp;
  <a href="#core-capabilities">Capabilities</a>
  &nbsp;&middot;&nbsp;
  <a href="#dual-theme-parity">Themes</a>
  &nbsp;&middot;&nbsp;
  <a href="#safety-model">Safety Model</a>
  &nbsp;&middot;&nbsp;
  <a href="#core-workflows">Workflows</a>
  &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#build-from-source">Build</a>
</p>

<br>

**AI Term** keeps a real, live terminal at the center of your server operations. Connections, WebGL2 multi-tab SSH sessions, controlled AI Agent workflows, script recording, and side-by-side SFTP live inside one calm, high-density native desktop workbench — never turning your terminal into a chat-first wrapper.

Chat and Agent sessions operate strictly from the context you choose: diagnosing logs, inspecting and editing remote files with exact `+N / -N` diffs, drafting commands, and distilling recorded sessions into reusable scripts. Exact command text, target hosts, and risk classifications stay visible, and execution remains under explicit operator control.

> [!IMPORTANT]
> AI Term is under active development. Validate SSH, SFTP, and AI-assisted changes in a staging or test environment before running them on production systems.

<br>

## Live Product Tour

<p align="center">
  <img src="docs/assets/ai-term-tour.webp" width="1200" alt="AI Term product tour captured from the current desktop interface, showing live SSH with AI Agent, script recording, SFTP file transfer, and Obsidian Dark and Pure Airy White themes">
</p>

<table width="100%">
  <thead>
    <tr>
      <th width="25%" align="left">01 &middot; Live SSH + AI Agent</th>
      <th width="25%" align="left">02 &middot; Script Studio</th>
      <th width="25%" align="left">03 &middot; Side-by-Side SFTP</th>
      <th width="25%" align="left">04 &middot; Light Theme Parity</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td valign="top">Live diagnostics in xterm.js 5.5 WebGL2 alongside folded Agent work logs, exact remote file diffs, and reviewable command cards.</td>
      <td valign="top">Record commands and output into syntax-highlighted shell playbooks with automatic high-risk execution warnings and one-click run.</td>
      <td valign="top">Local and remote directory trees with automatic host and working-directory detection synced from the active SSH session.</td>
      <td valign="top"><strong>Pure Airy White</strong> shares 100% geometry, spacing, and typography with <strong>Layered Obsidian Slate</strong> across every surface.</td>
    </tr>
  </tbody>
</table>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## Core Capabilities

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-pillars-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-pillars-light.svg">
    <img src="docs/assets/readme-pillars-dark.svg" width="1200" alt="AI Term core capabilities: WebGL2 SSH and Bastions, Controlled AI Agent and Chat, AST Risk Policy and Scoped Access, Exact Remote File Diffs, Script Recording with AI Studio, and Side-by-Side SFTP Workbench">
  </picture>
</p>

## Dual-Theme Parity

<p align="center">
  <img src="docs/assets/ai-term-overview.png" width="1200" alt="AI Term dual-theme showcase comparing the Layered Obsidian Slate dark theme and Pure Airy White light theme">
</p>

Captured directly from the Vue 3.5 desktop interface in **Layered Obsidian Slate (Dark)** and **Pure Airy White (Light)**. Both themes are driven by a single 3-layer CSS token system with zero per-theme layout overrides, custom desktop dialogs and dropdowns, calm cool-slate primary actions, restrained emerald micro-accents, and platform-tuned typography for macOS, Windows, and Linux.

| Theme | Surface Hierarchy | Primary Action | Brand Micro-Accent |
| --- | --- | --- | --- |
| **Layered Obsidian Slate** (Dark) | `#0a0c10` canvas &rarr; `#0d1015` chrome &rarr; `#131720` panel &rarr; `#1c222d` elevated | Cool Slate `#333c4d` | Emerald `#10b981` / `#34d399` |
| **Pure Airy White** (Light) | `#ffffff` canvas &amp; panels &middot; `#f8f9fb` chrome &middot; `#f1f3f6` tracks | Cool Slate `#475060` | Emerald `#10b981` / `#0f8a5f` |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## Safety Model

AI Term separates **convenience** from **silent risk**. Default Agent sessions enforce AST-based command policy checks and per-operation approvals; when you want autonomous execution for a specific investigation or remediation, you can explicitly authorize **Scoped Full Access** for one new Agent task while keeping every backend safety invariant intact.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-safety-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-safety-light.svg">
    <img src="docs/assets/readme-safety-dark.svg" width="1200" alt="AI Term dual-mode execution safety pipeline showing Controlled Policy Mode, Scoped Full Access Mode, and invariant Rust backend guardrails">
  </picture>
</p>

| Mode | Command &amp; Tool Policy | Scope | Always-On Rust Guardrails |
| --- | --- | --- | --- |
| **Controlled Policy** *(Default)* | `tree-sitter-bash` AST compound-command risk checks; approve once, save **Always allow** prefix rules (**Settings &gt; Agent**), and require explicit confirmation for sensitive or high-risk commands. | Persistent default for all sessions | Target host/session binding, expiring authorization lease, transport validation, remote file-version conflict checks, visible exact commands, and auditable execution records. |
| **Scoped Full Access** *(Opt-in)* | Runs terminal commands, remote file tools, and independent SSH tasks without interrupting for policy approval after acknowledging the risk warning. | Strictly bound to **one single Agent task** | Same invariant backend enforcement — never silently kills running commands or hides exact operation text, targets, or diffs. |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## Core Workflows

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <h3>SSH &amp; Bastions</h3>
      <ul>
        <li><strong>WebGL2 multi-tab terminal</strong> powered by <code>xterm.js 5.5</code> with <code>OSC 133</code> shell integration and clean internal probe filtering.</li>
        <li><strong>Unified bastion model</strong> for direct hosts, jump bastions, gateway domains, and interactive jump menus with separate gateway &amp; target credentials (password or SSH key).</li>
        <li><strong>Effortless tab orchestration</strong>: searchable tab list, smooth wheel/arrow tab scrolling, drag-to-reorder (preserving live Agents and sync targets), and <code>Ctrl+R</code> instant reconnect on exited shells.</li>
        <li><strong>Synchronized multi-tab broadcast</strong> across selected terminals with one-click stop and clear paused-prompt indicators.</li>
        <li><strong>Quick-command bar</strong> and per-connection command history persisted locally.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>AI Assistant &amp; Controlled Agent</h3>
      <ul>
        <li><strong>Provider freedom</strong>: OpenAI-compatible APIs, custom HTTP endpoints, or local Ollama-style services with configurable per-provider timeouts.</li>
        <li><strong>Unified model &amp; reasoning picker</strong> across Chat and Agent composers, with per-session reasoning effort (<code>low</code>, <code>medium</code>, <code>high</code>, <code>xhigh</code>, <em>Follow configuration</em>, or <em>Service default</em>).</li>
        <li><strong>Explicit context attachment</strong>: attach selected terminal output, recent snapshots, command history, and per-host knowledge on demand.</li>
        <li><strong>Transparent Agent execution</strong>: folded reasoning &amp; work logs, persistent phase/elapsed timers, checkpoints, background bound sessions with an explicit terminal takeover shield, and automatic conversation compaction.</li>
        <li><strong>Exact remote file diffs</strong> (<code>+N / -N</code>) with task-level file-change summaries and interrupt-and-continue recovery.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Script Recording + AI Studio</h3>
      <ul>
        <li><strong>Live session recording</strong> captures real commands and terminal output from an active operation window.</li>
        <li><strong>Flexible script drafting</strong> from recorded operations, a blank draft, or existing playbooks in your local script library.</li>
        <li><strong>Dedicated refinement workbench</strong>: syntax-highlighted Bash, PowerShell, CMD, and shell editor with dirty-state tracking, rename, copy, run, delete, and a script-bound AI refinement thread.</li>
        <li><strong>Pre-flight safety inspection</strong> automatically surfaces TODOs, unresolved placeholders, and high-risk command warnings (<code>sudo</code>, destructive patterns) before execution.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>SFTP Workbench &amp; Remote Editing</h3>
      <ul>
        <li><strong>Side-by-side local &amp; remote trees</strong> with automatic target server and working-directory detection from your active SSH terminal.</li>
        <li><strong>Inline remote text editor</strong> to inspect and update server configs without leaving the workbench.</li>
        <li><strong>Full transfer telemetry</strong> for files and directories: size, throughput speed, progress bar, ETA, destination path, and live task cancellation.</li>
        <li><strong>Bastion-resilient routing</strong>: native SFTP, OpenSSH gateway routing, and automatic terminal-based transfer fallbacks for restricted jump hosts.</li>
        <li><strong>Diagnostic transparency</strong>: internal probes stay hidden by default; enable <a href="docs/terminal-debug-mode.md">Debug Mode</a> in Settings to inspect raw protocol traffic.</li>
      </ul>
    </td>
  </tr>
</table>

<details>
<summary><b>Keyboard Shortcuts &amp; Operator Ergonomics</b></summary>

<br>

| Shortcut / Interaction | Behavior |
| --- | --- |
| `Ctrl+R` *(on exited / failed terminal)* | Reconnects the SSH session in-place within the same tab (active shells keep native history search). |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Cycles through open terminal tabs in order. |
| Drag tab horizontally | Reorders tabs while preserving running Agents, terminal state, and synchronized input targets (`Esc` cancels). |
| Middle-click tab / Context menu | Closes the tab, closes other tabs, or closes tabs to the right (always keeps at least one tab open). |
| Left navigation rail toggle | Switches instantly between **Layered Obsidian Slate** and **Pure Airy White**, persisted across launches. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## Architecture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-arch-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-arch-light.svg">
    <img src="docs/assets/readme-arch-dark.svg" width="1200" alt="AI Term system architecture blueprint connecting Vue 3.5 strict DDD frontend, Tauri v1 Rust native core engines, and scoped runtime targets">
  </picture>
</p>

- **Frontend (`frontend/src/`)**: Vue 3.5, TypeScript, Vite 5, and xterm.js 5.5 organized into six strict DDD bounded domains (`terminal`, `connections`, `ai`, `transfer`, `scripts`, `settings`) exposing public APIs exclusively via `index.ts`, `types.ts`, and `views.ts`, paired with `shared/` primitives and a canonical 3-layer CSS token cascade.
- **Backend (`src-tauri/`)**: Rust + Tauri v1 owning PTY/SSH/bastion orchestration (`portable-pty`, `ssh2`, OpenSSH), native & gateway SFTP transfers, `tree-sitter-bash` AST command risk policy & expiring leases, AI HTTP/SSE streaming, and local SQLite + OS credential storage.

<details>
<summary><b>Verification &amp; Quality Gates (Frontend + Rust)</b></summary>

```bash
# Frontend build, UI design contracts & DDD boundary checks
npm --prefix frontend run test:ui
npm --prefix frontend run test:architecture
npm --prefix frontend run build

# Domain test suites
npm --prefix frontend run test:ai
npm --prefix frontend run test:transfer
npm --prefix frontend run test:scripts
npm --prefix frontend run test:settings
npm --prefix frontend run test:terminal-debug

# Rust formatting, type-checking & backend tests
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## Install

Download prebuilt packages for your platform from [GitHub Releases](https://github.com/tf1997/ai-term/releases/latest) *(current release: **`v0.5.2`**)*:

| Platform | Architecture | Release Asset |
| --- | --- | --- |
| **macOS** | Universal (Apple Silicon + Intel) | `ai-term-v0.5.2-macos-universal.dmg` |
| **Windows** | x64 Installer / Portable | `ai-term-v0.5.2-windows-x64-installer.msi` &middot; `ai-term-v0.5.2-windows-x64-portable.zip` |
| **Ubuntu / Debian** | amd64 | `ai-term-v0.5.2-ubuntu-amd64.deb` |
| **Alpine / musl Linux** | x64 | `ai-term-v0.5.2-linux-x64-musl.tar.gz` |

> [!NOTE]
> The Linux musl build dynamically links against GTK and WebKitGTK runtime libraries required by Tauri (e.g., `gtk+3.0`, `webkit2gtk`, `librsvg`, `libayatana-appindicator` on Alpine).

## Build from Source

### Prerequisites

- **Node.js** `20+`
- **Rust** `stable` (`>= 1.90`)
- **Tauri v1** OS system dependencies
- **OpenSSH** client tools (`ssh`, `sftp`) available in `PATH`

### Desktop Build & Run

```bash
git clone https://github.com/tf1997/ai-term.git
cd ai-term/frontend
npm install
npm run test:ui
npm run build

cd ../src-tauri
cargo run
```

> [!TIP]
> The Tauri desktop binary serves `frontend/dist`, so build the frontend before running `cargo run`. For rapid UI iteration against the **real Rust backend** (real SQLite, PTY, SSH, and SFTP in your browser via Dev Bridge):
>
> ```bash
> npm --prefix frontend run dev:bridge
> ```
>
> Or run a frontend-only browser preview without the Rust backend:
>
> ```bash
> npm --prefix frontend run dev
> ```

## Privacy & Data Boundaries

| Boundary | How AI Term Handles It |
| --- | --- |
| **Local-First Persistence** | Connection profiles, command history, AI conversations, host knowledge, and scripts are stored locally in SQLite — zero external cloud sync or telemetry. |
| **On-Device Credentials** | SSH passwords and AI API keys stay on your machine: **macOS** uses Keychain, **Windows** uses Credential Manager, and **Linux** stores them locally in `ai-term.sqlite3` without requiring `secret-tool` or a desktop keyring. |
| **AI Endpoints &amp; Context Scope** | Accepts an API root (e.g. `https://provider.example/v1`) or a full Chat Completions URL. Only context explicitly selected and attached to a request is sent to your configured provider. Review your provider's retention policy before sending sensitive server output. |
| **Stream Timeouts &amp; Recovery** | Each AI profile defaults to `0` seconds (no app-enforced timeout). Positive values bound first/next chunk wait on streaming requests and total deadline on non-streaming calls. Interrupted or manually stopped streams preserve partial replies with error details and disable executable command actions. |

## Release & Contributing

- **Current Release**: `v0.5.2` — version tags trigger `.github/workflows/release.yml` to build all four platform targets and group commits automatically (with optional highlights in `.github/release-notes/<tag>.md`). Keep versions aligned across `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `AboutDialog.vue`.
- **Contributing**: Issues and focused pull requests are welcome. For terminal or transfer bug reports, include your OS, connection mode, OpenSSH version, and a sanitized reproduction path. See [AGENTS.md](AGENTS.md) for strict DDD boundaries, UI design tokens, and verification workflows.
- **License**: Licensed under the [Apache License 2.0](LICENSE).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

<p align="center">
  <sub>If <b>AI Term</b> fits your server workflow, consider starring the repository and sharing which SSH, bastion, or SFTP workflow we should sharpen next.</sub>
</p>
