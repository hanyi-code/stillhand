# Changelog

## Unreleased

- Separate literal text fill from explicit, bounded document-model edits; add an EditorKit-style binding adapter for blocks and variable-width text tables.
- Document model evidence, application persistence and unsupported structures separately, without prescribing document content or templates.

## 0.4.1

- Discover editable hosts without duplicating inherited editable descendants; support contenteditable text replacement with explicit DOM-only evidence and independent save verification.
- Add single-select fills, custom click-target discovery, exact visible-text targeting and bounded longer DOM field readback.
- Scope duplicate control labels by observed dialog/container ancestry, expose safe HTTP(S) link destinations and read hidden-input label toggle states.
- Hide the companion connection button while checking or connected, keeping it available when disconnected.

## 0.4.0

- Verify CodeMirror 5 fills against the editor document and synchronize backing form fields; refuse unsupported rich editor mutations.

- Add managed Linux headless Chrome and Edge startup, automatic companion loading and dedicated persistent profiles.
- Recover browser and manager exits without replaying page input; share one manager across MCP sessions.
- Add `browser_open` for opening an HTTP or HTTPS tab in an exact existing window; desktop tabs remain inactive.

## 0.3.3

- Limit browser companion support, packaging and host registration to Chrome and Edge.
- Use one Chromium extension package for both browsers.

## 0.3.2

- Keep browser discovery available when another browser profile disconnects, without replaying requests or suppressing cancellation.

## 0.3.1

- Add a browser companion for Chrome, Edge and Firefox, with authenticated local Native Messaging and frame-scoped page actions.
- Verify text replacement and scroll displacement without selecting tabs or activating browser windows; retain stale-document and cancellation protections.
- Preserve structured observations when optional screenshots are unavailable, and reject malformed native snapshots before caching them.
- Refuse native browser page input routes that can activate a browser; use the companion instead.

## 0.2.1

- Add native window closure, including minimized windows, with no restore or foreground keyboard fallback.
- Bind close requests to fresh discovery tokens and verify window disappearance; pending confirmations and uncertain results never count as completion.

## 0.2.0

- Default to automatic readback: verify filled controls directly, with full-window feedback for navigation, scrolling, keyboard delivery and explicit postconditions. Keep an explicit window override.
- Add macOS AX batch reads and Linux AT-SPI scoped lookup/readback with fresh accessibility caches.
- Reuse a fresh full observation for explicit verification, bound to its native process identity and transport generation.
- Treat incomplete accessibility walks as unknown and retain full readback fallback without replaying input.


## 0.1.5

- Add optional target-control readback for Windows control actions and semantic text input while retaining full-window readback by default.
- Mark observation scope explicitly; scoped results never claim window completeness. Preserve full postcondition verification and fresh window fallback when a control disappears.

## 0.1.4

- Avoid redundant control-tree preparation for window-scoped Windows keys when the native adapter validates the window at dispatch.
- Keep complete post-input observations, explicit postconditions and stale-token invalidation; without a pre-input baseline, report execution as unverified.


## 0.1.3

- Resolve exact Windows control selectors natively before actions while retaining complete post-action observations.
- Refuse incomplete or mismatched selector scopes and preserve duplicate-control checks.


## 0.1.2

- Execute Windows scrolling in the persistent native helper instead of launching a separate process.
- Update native list viewports without the focus side effects of standard scroll messages.
- Batch fresh target properties before dispatch while retaining full semantic observations and readback.
- Remove the obsolete one-shot Windows scroll helper.

## 0.1.1

- Recover stdio and native connections after disconnects or startup failures without replaying failed input.
- Invalidate observations from a previous connection before accepting new input.
- Use host task authorization by default; additional application/action prompts remain available through the optional `prompt` policy.

## 0.1.0

Initial version.

- Native desktop adapters for Windows, macOS and Linux.
- Background control discovery, clicks, field values and scrolling through supported routes.
- Window-directed keyboard input with silent defaults and single-operation foreground consent.
- Atomic observe, resolve, act and readback steps with per-device scheduling.
- Request-scoped cancellation, fresh target handles and explicit outcome checks.
- A stdio MCP server and optional agent skill.
