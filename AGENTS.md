# AI Term — Engineering & UI Design Guidelines

This document is the authoritative reference for architecture boundaries, UI design rules, CSS structure, and verification workflows in **AI Term**. Follow these conventions for every change.

---

## 1. Product Positioning & Core Principles

- **SSH-first desktop workbench**: The live terminal is always the primary surface and source of truth. Connections, SFTP, command history, scripts, and AI support the operator without turning the app into a chat-first wrapper or bloated dashboard.
- **Explicit user control & reviewable safety**: Default mode retains command policy and per-operation approvals. A user may explicitly authorize Full Access for one new Agent task after the risk warning; that task runs terminal commands, file tools, and independent SSH tasks without further policy approval. Keep backend target binding, expiring authorization, transport validation, file-version checks, and execution records in both modes. Never silently kill running commands or hide exact operation text/targets/results.
- **Direct, calm, technically credible tone**: High information density without clutter; readable under operational pressure across macOS, Windows, and Linux.

---

## 2. Repository & Frontend Architecture

- **Backend (`src-tauri/`)**: Rust + Tauri v1. Owns PTY/SSH/bastion sessions, native & OpenSSH SFTP, SQLite local persistence, OS credential storage, command policy analysis, and AI HTTP/SSE streaming.
- **Frontend (`frontend/src/`)**: Vue 3.5 + TypeScript + Vite 5 + xterm.js 5.5, organized with strict DDD boundaries (enforced by `npm --prefix frontend run test:architecture`):
  - `src/shared/` — Cross-cutting primitives (`styles/`, `ui/`, `platform/`, `security/`, `shell/`, `forms/`, `content/`). **Must never import from `app/` or `domains/`.**
  - `src/domains/<name>/` — Six bounded domains (`ai`, `connections`, `scripts`, `settings`, `terminal`, `transfer`), each split into `domain/`, `application/`, `infrastructure/`, `presentation/`, exposing public APIs exclusively through `index.ts`, `types.ts`, and `views.ts`.
  - `src/app/` — Shell composition (`AppShell.vue`, `WindowCaptionControls.vue`, `AboutDialog.vue`, `layout/`, `styles/`).
- **Custom Desktop Controls Only**: Never use browser-native `window.alert`, `window.confirm`, `window.prompt`, or native `<select>`. Always use `AppDialogHost` (`appAlert` / `appConfirm` / `appPrompt` in `src/shared/ui/appDialog.ts`) and `UiSelect` (`src/shared/ui/UiSelect.vue`). Use `UiIcon` (`lucide-vue-next`) instead of raw emoji/Unicode glyphs.

---

## 3. UI Design System (Authoritative Spec)

### 3.1 Theme Surfaces (Light & Dark Parity)
- **Light Theme (Pure Airy White)**:
  - Content & panels (`--bg-canvas`, `--bg-panel`, `--bg-elevated`): pure `#ffffff`.
  - Outer chrome & subtle bars (`--bg-chrome`, `--bg-track`): whisper-light `#f8f9fb` / `#f1f3f6`.
  - Borders: hairline `#ebedf0` / `#dfe3e8`. Never wrap the terminal in a heavy grey frame.
- **Dark Theme (Layered Obsidian Slate)**:
  - Layered depth: `#0a0c10` (`--bg-canvas`) → `#0d1015` (`--bg-chrome`) → `#131720` (`--bg-panel`) → `#1c222d` (`--bg-elevated`).
  - Hairline translucent borders: `rgba(255, 255, 255, 0.07)` / `rgba(255, 255, 255, 0.115)`.
- **Layout Parity Rule**: Light and Dark themes must share identical geometry, spacing, and typography — theme switching only recolors via semantic CSS tokens in `tokens.css`.

### 3.2 Controls, Buttons & Selection States
- **Primary Actions (Calm Cool Slate — NO solid green bricks, NO harsh pure black/white blocks)**:
  - **Light Mode**: `--accent-btn-bg: #475060` (hover `#363e4d`, active `#2a313e`), `#ffffff` ink.
  - **Dark Mode**: `--accent-btn-bg: #333c4d` (hover `#3f4a5f`, active `#2a3241`), hairline border `rgba(255, 255, 255, 0.14)`, `#eef2f7` ink.
- **Secondary / Toolbar Actions** (e.g., Script Run `▷`, idle send buttons):
  - Quiet neutral tinted pills (`--accent-tint-bg`, `--accent-tint-border`, `--accent-tint-text`).
  - Disabled buttons must always drop to quiet neutral `--bg-track` + `--text-muted` (never faded muddy accent colors).
- **Selection & Active States**:
  - Selected list/table rows (SFTP, connections, history, session list, dropdowns) use subtle neutral surface elevation (`--bg-active` / `--bg-chrome`), never colored washes.
  - Segmented controls (`终端 | 文件`, `历史 | AI | 脚本`, `SFTP | 终端传输`, `对话 | Agent`, Settings tabs) sit in a `--bg-track` pill container with an elevated `--bg-elevated` + `--shadow-pill` active item. Always scope hover rules with `:not(.active):hover:not(:disabled)` so hovering an active tab never washes it out.
- **Checkboxes & Focus Rings**:
  - Checkboxes use calm neutral slate (`accent-color: var(--control-check)`).
  - Inputs, dropdowns, and `:focus-visible` outlines use neutral slate (`--focus-border` & `--focus-ring`), never neon green rings.

### 3.3 Restrained Emerald Micro-Accent Whitelist (<= 5% Surface Area)
Emerald (`--accent: #10b981`, `--accent-text`, `--accent-soft`) is AI Term's brand accent and must be used with strict restraint:
- **Allowed (Micro-Accents Only)**:
  - 5–7px live/connected/running status dots.
  - 12–15px completion checkmarks (`✓`), dropdown selected check, AI sparkles icon, brand logo, and Agent takeover shield icon.
  - File diff additions (`+N` badge and soft diff-add row tint), small `已完成`/`已验证` badges, and 3px transfer progress bar.
  - Optional toggle switch ON track.
- **Forbidden**:
  - Primary or secondary solid buttons.
  - Prose text, status sentences, headings, tab labels, or Markdown links (use `--link-color` muted slate-blue for links).
  - Full-row selection backgrounds, folder icon fills, checkboxes, focus rings, or modal capability cards.

### 3.4 Strictly Forbidden Visual Anti-Patterns
- **NO left-edge thickened accent stripes**: Never use `border-left: 2px|3px solid ...` or `box-shadow: inset 2px|3px 0 0 ...` on rows, cards, banners, toasts, or code lines. Use clean uniform borders and rounded surfaces.
- **NO subpixel or micro font sizes**: Only use integer sizes (`11px`, `12px`, `13px`, `14px`, `16px`). Never use `9px`, `10px`, `10.5px`, `11.5px`, or `12.5px`. Never use `font-weight` above `600` (`650`, `700`, `800`).
- **Platform Typography**: macOS keeps native `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC"`; Windows prioritizes ClearType `"Segoe UI Variable Text", "Segoe UI"` with `"Noto Sans SC Variable"` CJK fallback.

### 3.5 Unified Modal & Inspector Dialog Chrome
- **Shared shell**: Every modal and inspector dialog uses `border-radius: var(--radius-lg)` (`12px`), `border: 1px solid var(--border-default)`, `background: var(--bg-panel)`, `box-shadow: var(--shadow-modal)`, and `background: var(--backdrop-scrim)` with `backdrop-filter: blur(6px)`.
- **Compact, balanced headers (NO stacked empty toolbars)**:
  - Header surface is `--bg-chrome` with a 1px `--border-subtle` bottom divider and consistent `28px × 28px` close button (`15px` `close` icon).
  - For wide inspector/preview/diff dialogs (command output, code preview, file diff, history preview, script editor), collapse metadata into inline pills beside the title and place lightweight controls (wrap toggle, copy, actions) on the right side of the header separated from the close button by a `1px × 14px` vertical hairline divider — never stack a second full-width strip underneath for a single checkbox or button.
  - For form/confirmation dialogs with a subtitle, top-align the close button flush with the title row (`align-items: flex-start` + `margin-top: -2px`) so it never floats vertically in mid-air across multi-line headers.

---

## 4. Global CSS Architecture (Single Source of Truth)

All global stylesheets are imported in a deterministic 3-layer cascade from `frontend/src/app/styles/index.css`:

1. **Layer 1 — Shared Design System (`frontend/src/shared/styles/`)**
   - `tokens.css`: **The single source of truth** for all Dark & Light color, surface, border, button, focus, radius, and shadow tokens.
   - `foundation.css`: Reset, base typography scale, platform font rules, base form/button defaults, scrollbar & selection rules.
   - `typography.css`: Text scale & legibility polish.
   - `markdown.css`: Shared Markdown prose rendering.
2. **Layer 2 — App Shell & Overlays (`frontend/src/app/styles/`)**
   - `shell.css`: Titlebar, left rail, split panes, resizers, segmented bars, session view switching.
   - `overlays.css`: Modals, popovers, context menus, toasts, SSH/editor dialogs.
   - `motion.css` & `responsive.css`: Transitions (`prefers-reduced-motion` compliant) and viewport breakpoints.
3. **Layer 3 — Domain Styles (`frontend/src/domains/*/presentation/styles/`)**
   - **One canonical stylesheet per domain** (terminal keeps `terminal.css`, `terminal-tabs.css`, `history.css` for clarity):
     - `settings/presentation/styles/settings.css`
     - `terminal/presentation/styles/terminal.css`, `terminal-tabs.css`, `history.css`
     - `transfer/presentation/styles/transfer.css`
     - `scripts/presentation/styles/scripts.css`
     - `ai/presentation/styles/ai-panel.css` (and component-scoped `<style scoped>` for message cards)

**CSS Maintenance Rules**:
- **Never add patch/override layers** (`*-polish.css`, `*-final.css`, `*-overrides.css`, `theme-light.css`, `modern-theme.css`). Edit the owning stylesheet directly.
- **Never duplicate layout rules per theme**; only override CSS custom properties on `:root[data-theme="light"]` in `tokens.css`.
- **Never inflate specificity** with long `:not(...)` chains on bare tags — wrap exclusions in `:where(...)`.

---

## 5. Development, Testing & Verification

### Frontend Checks
```bash
npm --prefix frontend run build            # vue-tsc --noEmit && vite build
npm --prefix frontend run test:ui          # UI & architecture contract suite
npm --prefix frontend run test:architecture
npm --prefix frontend run test:settings
npm --prefix frontend run test:ai
npm --prefix frontend run test:transfer
npm --prefix frontend run test:scripts
npm --prefix frontend run test:terminal-debug
```

### Rust Backend Checks
```bash
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

### Real-Backend Browser Preview (Dev Bridge)
For live visual and interactive UI verification against real SQLite data, PTYs, and SFTP without manual desktop relaunches:
```bash
npm --prefix frontend run dev:bridge
```
Always visually inspect **both Light and Dark themes** (and narrow/Windows layouts when changing shell or spacing) after UI changes.

---

## 6. Git & Release Conventions

- Write concise, descriptive English commit subjects (e.g., `fix(terminal): ...`, `feat(ui): ...`, `refactor(styles): ...`).
- Never commit `.DS_Store`, `outputs/`, or temporary scratch files.
- Never `git push` unless explicitly requested by the user.
- Keep versions aligned across `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `AboutDialog.vue` when preparing a release.
