# UI part 3: landing, sign-in, onboarding, owl, emails — design

Status: approved 2026-12-04. Part 3 of `2026-12-01-ui-redesign-design.md` (§6). Amends that
document's §5.6 (mascot) and builds on `2026-12-04-ui-dusk-palette-design.md` (the lighter Dusk palette,
already shipped). Mockups reviewed in a browser session; the ones worth keeping are copied into
`docs/design/mockups/2026-12-04-ui-part3/` (see §10).

## 1. Why

Everything a person sees before reaching a chat still looks like an older, different product: the login and
register pages use near-black "hacker" styling and copy ("Ідентифікація", "Отримати доступ",
"СКИНУТИ_ПАРОЛЬ →", steps IDENTITY / CREDENTIALS / CONFIRM, placeholder "cipher_agent_7"); the 2FA code
dialog is a white light-mode card with hard-coded Ukrainian text and the old name "Messenger"; the emails are
bare text, the verification one in English. The approved landing (2026-12-02) is near-black with a warm amber
accent, while the app has just moved to a lighter night-violet palette. Part 3 makes the whole path,
landing → sign-in → setup → chat, one product: calm, friendly, Telegram-like, Vesper's violet atmosphere.

## 2. Goals, non-goals, anti-goals

Goals
- One visual language from landing to chat: palette A (Dusk tokens), the emblem, the owl.
- Plain, warm copy in `uk` and `en`; every user-visible string through next-intl.
- The living owl (emblem head with emotions via the eyes) as the mascot on onboarding, empty, loading and
  error screens.
- Styled, honest emails in the person's UI language; the email-verification token expires.

Non-goals
- No change to auth flows or crypto (same endpoints, same steps, same key handling), except the two server
  changes in §5.7 (verification-token expiry, email locale).
- No light theme. No new 2FA features (2FA backup codes stay in M6).
- No change to chat screens beyond the owl in empty/loading/error states.

Anti-goals (a failure even if it works)
- Anything that reads as a terminal / "darknet" / coder UI: near-black bases, monospace used as decoration,
  agent/cipher wording, pathos ("захищено", "військове шифрування").
- Em dashes in user-facing text (they read as machine-written; see §5.1).
- Claims the code does not back up (CLAUDE.md §1.2).

## 3. Constraints

- CLAUDE.md §2 in full. Notably: no `dangerouslySetInnerHTML` with non-constant data; strict CSP (fonts
  self-hosted, no runtime Google requests); escape user data in email HTML; never log full emails.
- Fonts via `next/font` (downloaded at build time, served from our origin): Onest, Unbounded, JetBrains Mono.
  No new npm dependency.
- `prefers-reduced-motion`: every animation has a still or fade variant.
- Server changes: DTO validation, a Prisma migration, e2e tests against the local Docker Postgres.
- Wording: "Recovery Key" is **«код відновлення»** (uk) / **"recovery code"** (en) in user-facing text;
  technical identifiers stay (`recoveryKey`, `rk1:`).

## 4. Approaches considered

- **Palette for the outside screens.** (a) Keep the near-black "night grid" for landing/auth and the violet
  app inside; (b) one palette A everywhere. The user rejected the near-black look in the chat (Codex mockup
  v3) and, after a side-by-side of the landing in both palettes, **picked (b)**: the step landing → login →
  app should not feel like two products.
- **Mascot** (decided 2026-12-02): A two owls, B no mascot, C the emblem comes alive. **C**; the round owl of
  §5.6 is dropped.
- **Auth layout.** (a) Full landing-style pages with rails and big headings; (b) a centred card on the app's
  wallpaper. **(b)**, shown in the mockup and approved: it is the same surface the person sees right after.

## 5. Decisions

### 5.1 Visual language (all part-3 screens)

- Colours: the Dusk tokens from `globals.css` only (no new hard-coded colours). Background = the app
  wallpaper (sky gradient + white pattern, `components/ui/Wallpaper.tsx`). Cards: `--bg-surface` (#1f1b2b),
  1 px `rgba(255,255,255,.08)` border, radius 22 px, soft shadow. Inputs: `rgba(255,255,255,.05)` fill,
  `.10` border, radius 14 px, focus ring in `--accent`. Primary button: pill, `--star` (#8b5cf6), white text.
  Secondary: transparent pill with a light border. Links: `--highlight` (#b9a2ff).
- Fonts: **Onest** for all text in part-3 screens; **Unbounded** only for the "VESPER" wordmark and the
  landing headings; **JetBrains Mono** only where characters must be unambiguous or mean "machine view":
  the recovery code, the device-approval code, the 2FA manual key, the landing's server-view cipher block
  and its terminal section. (The chat itself keeps Inter for now: see §9.)
- Copy rules: plain words; no "ключі" for normal users; no pathos; **no "—" (em dash) anywhere in
  user-facing text**: rewrite the sentence (comma, colon, two sentences); if a dash is truly needed use
  " - ". Applies to `messages/uk.json`, `messages/en.json`, the landing and emails. Code comments and
  technical docs are not affected. Existing "—" in the message files (uk 15, en 12) are rewritten in part 3.

### 5.2 Landing (replaces `client/src/app/page.tsx`)

- Build the approved mockup `docs/design/mockups/2026-12-02-ui-part3/landing.html` (structure, sections,
  copy, motion as recorded in that session) **recoloured to palette A**, as in
  `mockups/2026-12-04-ui-part3/landing-a.html`: base #17122a with the app's sky at the top, violet primary
  buttons, lavender ✦ and accents, cards in panel colour, bubbles as in the app, white moon.
- Section labels ("✦ ЯК ЦЕ ПРАЦЮЄ", "ЩО ВМІЄ" …) move from monospace to Onest small caps; monospace stays
  only in the server-view cipher block and the "Для тих, хто хоче глибше" terminal. That block's caption
  "а так — сервер" becomes "а так бачить сервер" (no em dash, §5.1).
- Every technical line is re-checked against `docs/ARCHITECTURE.md` and `SECURITY.md` before shipping
  (honesty notes from the 2026-12-02 session stand: reactions are visible to the server; calls are
  "шифруються в дорозі" only; channels are public; Telegram is not named).
- Signed-in visitors of `/` go to `/chat` (as today, `client/src/proxy.ts`); guests see the landing.
- The same landing is also served at **`/about`**, always, with no redirect (user decision 2026-12-04): a
  signed-in visitor there sees "Відкрити чати" in place of "Увійти / Створити акаунт" (decided by the
  presence of the `refreshToken` cookie, as the proxy does; no request). Ways in: "Про Vesper" in Settings
  and the emblem on the sign-in card. `/about` is not added to the proxy's redirect list.

### 5.3 Sign-in pages

All are the centred card of §5.1 on the wallpaper, emblem + "VESPER" on top. Mockup: `auth-2fa.html` (1).

- **Login**: "З поверненням" / "Увійдіть, щоб продовжити розмови"; Email; Пароль (show/hide toggle);
  "Забули пароль?"; button "Увійти"; "Немає акаунта? Створити". After `?verified=true`: a short success line
  in the card.
- **Register**: **one screen** (the three steps go): Ім'я (nickname, min 3 as today), Email, Пароль,
  Повторіть пароль (**both password fields stay**, each with show/hide), consent checkbox with the existing
  terms/privacy links, "Створити акаунт", "Вже є акаунт? Увійти". Password minimum stays **6** (server rule
  unchanged). Mockup `onboarding.html` (1) shows one password field; the user decided to keep the second.
- **Verify pending** ("Перевірте пошту"): sleeping owl; "Ми надіслали лист на {email}. Натисніть посилання в
  ньому і повертайтеся сюди."; "Надіслати ще раз" (cooldown as today); spam hint; "Назад до входу". With
  `?error=invalid-token`: error owl, "Посилання застаріло або вже використане", resend button.
- **Forgot / reset password**: same card; reset page says that all devices will be signed out (true: reset
  revokes every session) and messages stay.
- Language switcher (uk/en) stays reachable on these pages.

### 5.4 Two-factor screens

- **Login 2FA dialog** (`components/auth/TwoFactorVerifyModal.tsx`, rewritten): same card over the login page,
  light backdrop (`rgba(23,18,42,.3)` + small blur, not black); owl head with a soft glow; "Ще один крок" /
  "Введіть 6 цифр із застосунку для кодів (наприклад, Google Authenticator)"; six digit cells (3 + 3), paste
  fills all, auto-submit on the sixth digit, error shakes the cells and clears them; "Підтвердити";
  "Назад до входу"; close ✕. All strings i18n (today they are hard-coded); the "Messenger" name goes.
- **Settings → Безпека → 2FA** (`components/settings/TwoFactorSection.tsx`, restyled): dark section card,
  status row ("Код із застосунку · Увімкнено/Вимкнено"); enable flow in two numbered steps (scan QR or type
  the key in mono, then the same digit cells); disable asks for the current code and the password as today.
  Footer line: "Навіть якщо хтось дізнається ваш пароль, без коду з телефону він не увійде." The stale
  "Recovery PIN" sentence goes; any remaining claim about what else 2FA guards is re-checked against the
  server before it is written. All strings i18n.
- Shared `DigitCells` component for both.

### 5.5 Account setup and new devices (mockup `onboarding.html` 3–6)

Same card, owl on top. Existing logic and components stay (`AccountGate`, `SetupRecoveryKey`,
`RecoveryKeyInput`, `NeedsKeys`, `ApprovalPrompt`, `AccountCard`); they are restyled and their copy rewritten.

- **"Ваш код відновлення"**: owl; "Якщо колись загубите всі свої пристрої, лише цей код поверне ваші
  повідомлення. Ми його не бачимо й відновити не зможемо."; the code in mono, in groups; "Копіювати",
  "Завантажити"; "Я зберіг код". The downloaded file text is rewritten in the same plain words.
- **"Перевіримо, що збережено"**: retype field (mono); dashes are inserted automatically, case-insensitive,
  a typo is flagged as soon as it is certain (existing `rk_typo` logic); "Продовжити"; "Показати код ще раз".
- **"Додайте цей пристрій"**: QR + the short approval code (format as today, e.g. `K4TP-9XMR`) + countdown;
  instructions "Налаштування → Пристрої → Додати пристрій" (must match the real settings label); fallback
  link "Іншого пристрою немає, ввести код відновлення".
- **"Усе готово"**: happy owl, "Ваші розмови вже на цьому пристрої.", button "До чатів". New screen, shown
  once after setup, recovery or approval.
- **Errors** (`error_inconsistent`, `error_device_limit`, `error_network`): error owl, the existing messages
  rewritten plainly, "Спробувати знову" / "Вийти".

### 5.6 Mascot: the living owl (replaces §5.6 of the 2026-12-01 design)

- The emblem's head (from `client/public/icons/emblem.svg`), lavender `#e0d5fa`, amber beak; emotions only
  through the eyes. Poses: **idle** (amber eyes, blinks every ~5 s), **sleep** (closed lines + "z"; waiting
  and empty states), **error** (frowning eyes and brows), **happy** (closed arcs). No bobbing.
- One inline-SVG React component `Owl` with a `mood` prop; no remote assets. Optional soft violet glow
  behind it. Reduced motion: no blink.
- Where: auth/verify/setup/device screens, the 2FA dialog, empty chat list, empty chat, account loading,
  error screens. The app icon, PWA icons and favicon are the **full emblem**, not the owl head.

### 5.7 Emails (server)

- Templates for **verification** and **password reset** (and the admin report notification re-skinned to
  the same frame): table layout, inline styles, max width 480 px, dark sky frame (#17122a), emblem +
  "VESPER", a card (#1f1b2b), one violet pill button, the link also as text, an expiry/ignore note, footer
  "Ми ніколи не просимо пароль чи код відновлення в листах. Vesper · месенджер для своїх". Arial/system
  fonts (web fonts are unreliable in mail). Mockup `emails.html`.
- **Emblem attached inline (CID)**, not loaded from our server, so opening the email never contacts us.
  Every email also gets a plain-text part.
- Subjects: "Підтвердіть пошту для Vesper" / "Confirm your email for Vesper"; "Новий пароль для Vesper" /
  "Reset your Vesper password".
- **Language** (user decision): `register`, `resend-verification` and `forgot-password` accept an optional
  `locale` (`'uk' | 'en'`, class-validator `IsIn`); the client sends its current next-intl locale; missing →
  `uk`. Nothing is stored. Templates live in one server module with both languages.
- **Verification-token expiry** (user decision; closes a CLAUDE.md §2.2 gap): new column
  `User.emailVerifyExpires DateTime?` (migration), set to now + **24 h** on register and on resend;
  `verifyEmail` accepts only unexpired tokens and clears both fields. Tokens already sent before the
  migration become invalid (the person uses "Надіслати ще раз"). The email says "діє 24 години".
- Fix while here: `resendVerificationEmail` logs the full email address; log the user id instead (§2.5).
- User-controlled values in email HTML stay escaped (`escapeHtml`); links are built only from `CLIENT_URL`
  and URL-encoded tokens.

### 5.8 Appearance settings (from 2026-12-01 §5.7, still to build)

- Full "Вигляд" screen: live preview at the top, theme swatches, wallpaper Pattern / Sky / Plain / **Photo**
  (stays on the device, IndexedDB, rendered from a `blob:` URL, which CSP `img-src` already allows), twinkle
  toggle, message **text size** slider. Restyled to the §5.1 language. No other change to that decision.

### 5.9 App icons

From the 2026-12-02 handoff (files already in `client/public/icons/`): `manifest.json` with separate `any`
and `maskable` entries, `background_color` #17122a, `theme_color` #17122a; `layout.tsx` links
(favicon-32, apple-touch-icon); `sw.js` push `icon`/`badge` → `/icons/icon-192.png`, `/icons/badge-72.png`
and precache list; delete the old root `public/icon-192.png` and `public/icon-72.png`.

## 6. Delivery (one plan each, in this order)

1. **Sign-in UI**: shared auth card/inputs/`DigitCells`, `Owl`, login, register, verify-pending,
   forgot/reset, 2FA dialog, 2FA settings section, em-dash cleanup of the message files.
2. **Setup and devices**: recovery-code screens, new-device screen, "Усе готово", error states, owl in empty
   and loading states.
3. **Emails (server + client locale)**: migration, expiry, locale field, templates, log fix.
4. **Landing.**
5. **Appearance + icons.**

## 7. Testing

- Client (Vitest): `DigitCells` (paste, auto-submit at 6, backspace across cells, non-digits ignored),
  recovery-code retype formatting, `Owl` renders each mood, the 2FA dialog posts the code and shows the
  translated error; a test that `uk.json` and `en.json` contain no "—" and have the same keys.
- Server (Jest): email templates escape user data, include the CID emblem and a text part, pick the locale
  and fall back to `uk`; e2e: verification with an expired token is rejected and redirects to the error
  state, resend issues a fresh 24 h token, `locale` outside the allowlist is rejected by validation.
- Browser check per plan on desktop Chrome and a phone viewport: every screen of §5.3–5.5, reduced motion,
  no CSP violations; emails checked in the local SMTP sink and, before deploy, one real inbox (Gmail).
- Gates as in CLAUDE.md (tsc, eslint 0 errors, tests, `next build`).

## 8. Left to the builder

- Component structure and file names; which auth pages share a layout component.
- Exact owl eye geometry per mood within §5.6; glow size.
- Exact wording of strings not quoted here, following §5.1; English copy mirrors the Ukrainian.
- Email emblem PNG: rasterise `emblem.svg` at 2× (e.g. 120×100) into `server/assets/`; if no rasteriser is
  available without a new tool, use the existing `client/public/icons/badge-72.png` and say so.

## 9. Font inside the app (user decision 2026-12-04)

- The app interior keeps **Inter** for now (the measured Telegram metrics stay); part-3 screens and the
  landing use Onest as in §5.1. Revisit later.

## 10. Calls I made (not separately reviewed)

- English for "код відновлення" = "recovery code"; the M6 2FA backup codes are then called "резервні коди
  2FA" / "2FA backup codes" so the two never collide.
- The 2FA backdrop, digit-cell layout (3 + 3) and auto-submit behaviour.
- Emblem as CID attachment (privacy) rather than a hosted image.
- Admin report email re-skinned to the same frame (it is internal; cheap to keep consistent).
- Mockups kept in `docs/design/mockups/2026-12-04-ui-part3/`: `chat-tg-violet.html`, `auth-2fa.html`,
  `onboarding.html`, `emails.html`, `landing-a.html` (the two last-minute decisions, second password field
  and section-label font, are recorded here and not redrawn).
