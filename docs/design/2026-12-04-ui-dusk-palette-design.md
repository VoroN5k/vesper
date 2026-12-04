# UI part 3: lighter "Сутінки" palette — design

Status: approved 2026-12-04. Amends the palette in `2026-12-01-ui-redesign-design.md` (§ "Main theme Сутінки").

## Why

The near-black "night grid" palette (`#09070d`–`#0b0910`), picked for the owl screen and proposed as the
app's main colours, looked like a "darknet / hacker" messenger once applied to a whole chat screen
(Codex mockup `docs/design/mockups/codex/chat-v3.html`). The app should feel like Telegram's dark theme with
Vesper's violet atmosphere: calm, friendly, not pathos.

## Goals / non-goals

- Goal: the default theme "Сутінки" gets lighter graphite-violet surfaces, a softer violet sky and a white,
  barely visible wallpaper pattern.
- Non-goal: changing any element (shape, size, layout, glass pills, bubble form, fonts). Only colour tokens move.
- Non-goal: changing the "Північ" and "Захід" themes.
- Anti-goal: anything that reads as a terminal/coder UI (near-black base, monospace labels inside the app).

## Approaches

1. Codex mockup v3 (near-black night grid): rejected by the user, too dark.
2. Three Telegram-like palettes in a browser mockup: A night violet, B warm dusk, C light lavender.
   **User picked A**, with the explicit rule: take the colours only, keep the current elements.
3. The earlier proposal "near-black base for all themes" is dropped.

## Design

All values live in `client/src/app/globals.css` (`:root, html[data-theme="dusk"]`).

| Token | Before | After |
|---|---|---|
| `--sky-1 / -2 / -3` | `#3a2466 / #1a1233 / #0d0a1c` | `#3b2a66 / #241a40 / #17122a` |
| `--bg-base` | `#0d0a1c` | `#17122a` |
| `--bg-surface` | `#140e26` | `#1f1b2b` |
| `--bg-elevated` | `#1d1536` | `#2a253a` |
| `--panel-bg` | `rgba(20,14,38,.92)` | `rgba(31,27,43,.92)` |
| `--glass-bg` | `rgba(40,28,70,.55)` | `rgba(42,36,64,.6)` |
| `--glass-strong` (new; `.glass`: chat header, date pills, menus, tab bar) | hard-coded `rgba(14,14,22,.88)` | `rgba(31,27,43,.88)`; Midnight/Afterglow keep `rgba(14,14,22,.88)` |
| `--pattern-stroke` | `#c9a7ff` | `#ffffff` (opacity `.10` via new `--pattern-opacity`, other themes keep `.13`) |
| `--bubble-mine` | gradient `#8b5cf6 → #c084fc` | solid `#7c5ce0` |
| `--msg-mine-bg` | `rgba(139,92,246,.85)` | `rgba(124,92,224,.92)` |
| `--bubble-them`, `--msg-them-bg` | `rgba(44,34,74,.92)` | `rgba(42,36,64,.92)` |

| `--star` (send button, FAB, unread badges, avatar fallback) | gradient `#ffb86b → #ff7aa8` | solid `#8b5cf6` |
| `--star-solid` (send sparkles) | `#ff7aa8` | `#a78bfa` |
| `--highlight` (pinned label, active tab, reply name, twinkle stars) | `#ffcf7a` | `#b9a2ff` |

The warm amber→rose accent is dropped from Dusk (user, after the first build): variant A is violet throughout.

Unchanged: accent, text colours, status colours.

The browser `theme-color` (`layout.tsx`, `THEME_BG` in `lib/ui/appearance.ts`, the inline boot script) follows
`--bg-base` (`#17122a`). Swatch colours in `AppearancePicker.tsx` follow the new values.

Owl / recovery-code screens (part 3, not built yet) use this same base; their grid and glow behind the owl stay.

## Left to the builder

Exact alpha values may be nudged after a browser check in the real app, as long as the table's direction holds.
