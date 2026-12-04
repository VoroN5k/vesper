# UI/UX redesign: Telegram-style patterns, Vesper identity

Status: approved 2026-12-01; part 1 (foundation) implemented 2026-12-01. Mockups were reviewed in a browser session; their decisions are recorded here. The approved mockups are kept in `docs/design/mockups/2026-12-01-ui/` (HTML fragments made for the brainstorm viewer; they open in a browser without its frame styles, so headings and option cards look plain, but the phone/desktop frames are self-styled). Their pixel values are the reference for sizes; the key ones are repeated in §5.

## 1. Why

The current UI was never designed. On a phone it wastes space, everything is one dark colour in boxy blocks, there are no animations, long-press and swipe do not work, so a user cannot reply to or delete a message on mobile. Vesper is meant to be used daily by a small circle of friends, so it must feel at least as comfortable as Telegram.

Success: a friend can use Vesper on a phone for a day without hitting a missing or broken gesture, and the app looks like its own product, not a Telegram clone and not a template.

## 2. Goals, non-goals, anti-goals

**Goals**
- Telegram-like UX patterns on mobile and desktop: dense chat list, floating glass header/pin/input pills over a wallpaper, swipe to reply, long-press (mobile) / right-click (desktop) message menu with quick reactions, multi-select.
- Own identity: dusk palette, own wallpaper pattern, owl mascot, signature send animation.
- Smooth animations everywhere they help (screen transitions, menus, message appearance), with `prefers-reduced-motion` respected.

**Non-goals (this project)**
- Light theme. Only dark themes ship; the current half-done light mode is removed. A light theme ("Світанок") may come later.
- Theme sync between devices (needs a server part).
- Call history / a "Calls" tab (no server data for it).
- New messaging features beyond what the server already supports (e.g. "delete for me only").
- Any change to crypto, wire formats, or server authorization.

**Anti-goals (failure even if it "works")**
- Looks like a Telegram copy (same icons, wallpaper, colours, or Telegram's own animations).
- An animation that gets annoying after 1000 sends, or that delays typing the next message.
- A redesign that breaks existing behaviour (E2E flows, repair, account setup) or weakens §2 of CLAUDE.md (e.g. new `dangerouslySetInnerHTML`, remote images in wallpapers, CSP loosening).
- Jank on a mid-range phone (animations must stay on transform/opacity).

## 3. Constraints

- Stack stays: Next.js 16, React 19, Tailwind 4, Zustand, next-intl (`uk` + `en` for every new string).
- `framer-motion` is already a dependency (used in `components/ui/Unlock.tsx`) and works under the enforced CSP (`style-src 'self' 'unsafe-inline'`). **No new dependencies.**
- Components stay presentational; gesture and state logic go into hooks; pure helpers into `lib/` with Vitest tests.
- Business logic (hooks for messages, crypto worker, sockets, repair, inbox) is not rewritten. Only `components/`, `app/` pages, `globals.css`, `ThemeProvider`, and small UI hooks change.
- User-supplied wallpaper photo stays on the device (IndexedDB or similar local storage), is never uploaded, and is rendered via an object URL (`blob:`), which `img-src` must allow; if it does not, ask before changing CSP.
- Socket rate limit: `deleteMessage` shares `mutateLimiter` (30 per 60 s per socket). Delete authorization: own messages, or any message for group admins/owners (server rule, unchanged).

## 4. Approaches considered

1. **Rewrite the visual layer on the existing stack (chosen).** New design tokens in `globals.css`, SVG wallpaper, framer-motion for gestures (drag, long-press), `AnimatePresence`, layout and spring animations. Business hooks unchanged. Cost: framer-motion (~30–40 KB gzip) is loaded on the chat page where it was not before.
2. Pure CSS + hand-written pointer-event gestures. Lighter, but long-press/swipe/springs would be hand-rolled, and hand-rolled touch handling is exactly what is broken today.
3. A component kit (Radix/shadcn) + framer-motion. Accessible menus out of the box, but several new dependencies whose look must be overridden to fit the identity; more work than value at this size.

The user chose approach 1.

## 5. Decisions (from the mockup session)

### 5.1 Palette and themes
- Main theme **"Сутінки" (Dusk)**: background `#1a1233` with a radial sky gradient (`#3a2466` → `#1a1233` → `#0d0a1c`), own bubbles gradient `#8b5cf6 → #c084fc`, others' bubbles `rgba(44,34,74,.92)`, warm "star" accent `#ffb86b → #ff7aa8` (send button, FAB, unread badges), highlight text `#ffcf7a` (pinned label, active tab, reply name).
- Additional dark themes: **"Північ" (Midnight)** — navy `#0e1730`, bubbles `#2563eb → #38bdf8`, silver/cyan accent; **"Захід" (Afterglow)** — plum `#2a1528`, bubbles `#e11d74 → #fb923c`, peach/gold accent.
- All colours come from CSS custom properties set per theme (`data-theme` on `<html>`); components never hard-code theme colours.
- Theme choice is stored on the device (localStorage, applied before paint by the existing inline script in `app/layout.tsx` so there is no flash).

### 5.2 Wallpaper
- Own tiled SVG pattern (120×120 tile): 4-point stars, crescent moon, padlock, owl feather, tiny owl face, dots. Stroke in a light tint of the theme at ~13 % opacity, over the sky gradient.
- Options in settings: **Pattern** (default), **Sky** (gradient only), **Plain**, **Photo** (user's own, local only).
- Optional "twinkle": a few stars slowly fade in/out. On by default, off automatically under `prefers-reduced-motion`; toggle in settings.

### 5.3 Mobile layout (approved, see mockup "mobile-layout-v3")
- **Chat list** (dense): header with ✎ / "🦉 Vesper" / search icon, search pill "Пошук людей і чатів", folder chips (Усі / Особисті / Групи / Канали — filters over existing conversation types, client-side), rows with 38 px avatars, two lines (name + time; preview + unread badge), hairline separators. About 8 rows visible on a 390 pt phone. Floating FAB ✎ (new chat / group / channel).
  Mockup scale is a 300 px wide phone ≈ 0.77 of a 390 pt device; values below are device px. List: header pills ≈ 42 px, search ≈ 36 px, chips ≈ 28 px, avatar 48 px, row ≈ 62 px, name 17 px, preview 15 px. Chat: header/input pills ≈ 52 px, avatar 52 px, bubble text 17 px, bubble radius 20 px with a 5 px tail corner, 5 px gap between bubbles.
- **Bottom tab bar**: floating glass pill with three tabs — Контакти · Чати · Налаштування. No Calls tab. Shown on the three tab screens only; hidden inside an open chat (the chat's input pill takes its place).
- **Shell (builder-check answer, my call):** Contacts, Chats and Settings are screens inside one client shell, so the tab bar and slide transitions persist; the current `/settings` page content becomes a component of that shell. On desktop ☰ opens settings and contacts inside the left panel (Telegram Web style); the chat stays visible on the right.
- **Chat screen**: messages use the full screen; floating glass pills for header (back with unread count, name + status, avatar), pinned message, and input bar (attach, text, mic/send). Day separators as small glass pills. Message sizes stay as in the mockup (the user said messages are fine; only the list needed to be denser).
- **Swipe to reply**: swipe a bubble left → it follows the finger, a ↩ icon fades in, at the threshold a haptic tick (`navigator.vibrate` where available), release → reply bar with quote above the input.
- **Long-press**: background blurs and dims, the message lifts (scale ~1.04 + shadow), quick reactions row above it (❤️ 😂 👍 🔥 😮 😢 + "+" for the full picker), action menu below: Відповісти · Редагувати · Копіювати · Переслати · Закріпити · Вибрати · Видалити. Each action appears only when it applies today: Редагувати for own text messages within the existing edit window (`canEdit`), Переслати not for self-destructing messages (as `useForward` already refuses them), Видалити in red only when the server would allow it (own message, or group admin/owner). The mockup omitted Edit by mistake; existing behaviour must not be lost. Long-press must not trigger text selection or the iOS callout.
- **Multi-select** ("Вибрати"): checkboxes on bubbles, a top bar with count and Forward/Delete. My calls, to stay inside the existing socket limits without a server change: at most **30** messages can be selected (a hint shows at the cap); Delete is enabled only when every selected message is deletable by the user (otherwise disabled with a short reason); Delete asks for confirmation; deletes and forwards are sent one by one, and if some fail the user gets one toast ("N of M not deleted/forwarded") and the failed ones stay selected. Self-destructing messages are excluded from Forward as today.

### 5.4 Desktop layout (approved, mockup "desktop-layout")
- Floating left panel (≈300 px, resizable by drag, width stored locally) with the same dense list, search, folders, FAB; ☰ opens a menu with contacts, settings, appearance (no bottom tabs on desktop).
- Chat fills the rest over the wallpaper; messages, header, pin and input are in a centred column (~640 px max).
- Hover on a bubble shows ↩ and 🙂 buttons; right-click opens the same reactions + actions menu (with shortcut hints); double-click replies.
- Profile/media panel opens on the right as its own floating panel; the message column shifts instead of being covered.
- Breakpoint: the existing `md` (768 px) split between mobile and desktop layouts stays.

### 5.4a Navigation and URL state (user decision: in part 1, moved from M6)
- The open chat lives in the URL: `/chat?c=<conversationId>`; reload keeps the user in that chat, and the browser back button / Android back / iOS swipe-back go from chat to the list instead of leaving the app. Opening a chat pushes a history entry; going back pops it with the reverse slide.
- The active tab screen (Contacts / Chats / Settings) and settings sub-screens are also history entries on mobile, so back works there too.
- The `c` parameter is hostile input: it is parsed as a positive integer and only opens a conversation the user is a member of (from the user's own conversation list); otherwise the list is shown. It never triggers a server call by itself.
- This item is removed from M6 in CLAUDE.md when part 1 ships.

### 5.5 Send animation: "Вечірня зоря" (Evening Star)
- The new own bubble rises from the input in a short arc into place (~0.55 s, ease-out, slight overshoot), with a trail of a few sparkles (✦ / dots in the accent colour) that fade out; on landing a small star glints at the bubble corner.
- Chosen because it is beautiful but light enough to see 1000 times a day. It must not block input: the field clears and accepts typing immediately.
- Only for messages the user sends from this device; incoming messages use a simple fade/slide-in. Reduced motion → plain fade.

### 5.6 Mascot: round owl

> **Superseded 2026-12-04:** the round owl is dropped; the mascot is the living emblem owl, see
> `2026-12-04-ui-part3-design.md` §5.6. The text below is kept for history.
- Style B: plump, purple gradient body, cream belly with feather marks, big white eyes, blush, small orange beak and feet. Idle animations: blink, gentle bob.
- Poses needed: default, sleeping (empty states), holding a key/lock (Recovery Key screen), sad (errors), happy (success, e.g. account ready), small mark for the app icon / PWA icons / favicon.
- Drawn as inline SVG React components (no remote assets); the app icon PNGs are generated from the SVG.
- Where it appears: empty chat list / empty chat, loading of the account, Recovery Key screens, error states, login/register pages, app icon, a small "🦉 protected by end-to-end encryption" line in the desktop sidebar footer.

### 5.7 Appearance settings
- "Налаштування → Вигляд": live preview at the top, theme swatches (Сутінки / Північ / Захід), wallpaper (Pattern / Sky / Plain / Photo), twinkle toggle, message text size slider. No light/system mode switch (dark only).

### 5.8 Motion system (my proposal, not separately reviewed)
- One set of motion tokens: spring for things that move with the finger or pop (menus, bubbles), 150–250 ms ease-out for fades; screen transition list ↔ chat on mobile is a horizontal slide with the previous screen slightly parallaxed; panels slide in from their edge; menus scale from the press point.
- Only `transform` and `opacity` are animated. Everything has a reduced-motion variant (fade or none).

## 6. Delivery in parts

Each part gets its own plan (plans live outside the repo) and is shippable on its own:

1. **Foundation:** theme tokens and three dark themes, removal of light mode, wallpaper component, mobile/desktop shell (bottom tabs, floating sidebar, settings inside the shell), dense chat list with folders, screen transitions, URL state and back navigation (§5.4a).
2. **Chat:** bubbles, floating header/pin/input, day pills, swipe to reply, long-press and right-click menu with quick reactions, multi-select with forward/delete, "Вечірня зоря".
3. **Owl and onboarding:** owl SVG components and poses, empty/loading/error states, login/register/verify/reset pages, account setup and Recovery Key screens, Appearance settings, PWA icons.
4. **Remaining screens:** profile panel, media viewer, calls UI, modals (create group/channel, forward, schedule, report, avatar crop), main settings page.

Screens not yet mocked (part 3 and 4 screens) get a quick mockup at the start of their plan, in the same visual language.

## 7. Testing

- Vitest for new pure helpers (gesture thresholds, folder filtering, theme resolution, menu permission logic) and for hook logic that decides which actions are shown.
- Existing component tests (`ChatInput`, `ImageModal`, `VoiceBubble`, `LinkPreview`, `FileBubble`, …) keep passing or are updated with the new markup.
- Each part ends with a browser check on desktop Chrome and a mobile viewport (and the user's real phone where possible): gestures, animations, reduced motion, no CSP violations.
- Gates as in CLAUDE.md: client `tsc --noEmit`, `eslint` 0 errors, `vitest`, `next build`.

## 8. Left to the builder

- Exact component structure, file names and which existing components are rewritten vs adapted.
- Exact spring/duration values within the ranges above.
- How the long-press is detected (framer-motion `onTap`/pan events vs a small `useLongPress` hook) as long as it works on iOS Safari and Android Chrome and suppresses the native callout.
- Exact owl artwork details within style B.

## 9. Builder-check answers

- Mockups and sizes: in `docs/design/mockups/2026-12-01-ui/` and §5.3.
- Edit stays in the message menu (§5.3).
- Multi-select limits and failure UX (§5.3, my calls).
- Shell: tabs and settings inside one client shell; desktop settings in the left panel (§5.3, my call).
- URL state `/chat?c=<id>` and back navigation move into part 1 (§5.4a, user decision).

## 10. Amendments for part 2 (approved 2026-12-02)

- **Swipe between tabs (mobile, user request after the part 1 phone test):** on the three tab screens (Contacts, Chats, Settings main page) a horizontal swipe moves to the neighbouring tab in tab-bar order. The screen follows the finger and the tab-bar indicator follows too; release switches at more than 30 % of the width or on a fast flick, otherwise it springs back; rubber-band resistance at the first and last tab. Not active inside an open chat, inside a settings section, or for touches that start within 24 px of the left or right screen edge (left to the browser's back/forward gesture) or inside a horizontally scrolling row (folder chips). The gesture locks to an axis after about 10 px, so vertical scrolling and row long-press keep working. A swiped tab change is a history entry, like a tap. Reduced motion: the switch is instant.
- **Editing moves into the input bar** (user decision): an edit bar with the original text above the input, the text is placed in the input, ✓ saves, ✕ or Esc cancels, and the draft that was in the input comes back afterwards. Double-click on desktop now replies (§5.4); edit is in the menu.
- **Delete for admins:** the menu shows Видалити on other members' messages for group/channel owners and admins, as the server already allows.
- **One small toast component** for short results (multi-select partial failures, forward results, `openDirect` failures from part 1).
- **Swipe right on an open chat goes back to the list (mobile, approved 2026-12-02):** the installed PWA on iOS has no browser back gesture, so the chat follows the finger to the right with the list showing underneath (the part 1 parallax), and release past 30 % or on a flick goes back (history Back, like the back button); otherwise it springs back. Touches that start within 24 px of the left edge stay with the browser (Safari tab). Swipe-to-reply on bubbles is a left swipe, so the two do not conflict.
