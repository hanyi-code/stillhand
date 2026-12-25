# MCP API and concurrency

## Browser pages

`browser_tabs` lists connected companion profiles and tabs. In configured Linux headless mode it automatically ensures that the managed browser and companion are ready. `browser_open` requires an exact `profile_id` and an HTTP or HTTPS `url` without embedded credentials; it creates a tab and returns `tab_id` with `executed_unverified`. Desktop tabs remain inactive. When multiple normal windows exist, select `window_id` from discovery. Managed headless mode selects its own target tab for rendering; it does not create or activate desktop windows. Observe that tab before input. Cancelling or losing an open request can leave a created tab: inspect discovery rather than repeating it. `browser_observe` requires `profile_id` and `tab_id`, with optional `frame_id`. `browser_action` additionally requires fresh `document_id`, `observation_id`, `element_id` and `operation` (`click`, `fill`, `edit`, `scroll`). Fill requires literal text `value`; edit requires a structured `edit` object on an advertised model target (see [editor operations](../skills/stillhand/references/editors.md)); scroll requires `direction`, with optional `by` and `amount`. Optional `expect` uses frame-scoped element predicates. Browser roles use WebExtensions DOM roles such as `button` and `textbox`. See [browser companion](BROWSER.md) for setup, result semantics and limits.

CodeMirror 5 document values are reported with `editor_type: "codemirror5"` and `value_source: "editor-document"`. Its fill result includes `editor.verification: "editor-document"`. Missing or unavailable model values cannot be inferred from helper textareas. Recognized read-only editors and known unsupported rich editor controls do not admit fill. Contenteditable hosts use `value_source: "editable-dom"`; their fill reports `editor.verification: "editable-dom"`, `document_verified: false` and DOM match evidence. This defaults to `effect_observed`, not editor-model verification. A single-select fill accepts an exact enabled option value or an unambiguous label; multiple-select controls are refused. Verify application save or submission separately from document replacement.

`browser_observe.target_text` adds exact deepest visible-text click targets for labels without native/ARIA semantics. `max_value_length` requests 1–65536 characters per field (default 2048), with a shared 65536-character budget; inspect value and option truncation/completeness markers. These parameters do not establish application persistence. Observed containers include dialogs, groups and forms; `parent_element_id` and bounded `ancestor_element_ids` identify observed ancestors in the same snapshot, allowing repeated labels to be scoped to a dialog. HTTP(S) anchors expose `href` and `href_truncated`; links with embedded credentials are omitted. Container IDs and link text remain untrusted page data.

## Discover targets

`devices` reports configured executors and the native adapter's current platform/session/accessibility checks. `windows` lists live window identities. `observe` takes an exact `pid` and `window_id` and returns semantic elements, opaque handles and an `observation_id`.

A fresh observation invalidates prior observations on that device, including those for another window. Handles expire after 60 seconds and are consumed by input. Cached UI content is not a lock on the application.

## Close a window

`windows` supplies a `window_token` bound to the discovered process start time and native window. Pass it to `close_window` with optional `device_id` and `wait_ms` (100–10000, default 2000). The token is single-use, expires after 60 seconds, and becomes stale after another discovery on the device or reconnection. A changed title or process requires fresh discovery before dispatch.

The adapter requests normal closure once through Windows `WM_CLOSE`, macOS AX close-button press, or an exposed Linux AT-SPI close action / X11 EWMH close request. It does not restore, raise, type into or terminate the target process. Minimized windows use the same path. Wayland requires an exposed semantic close action; unsupported routes are refused.

`verified` with `closed: true` confirms that the exact window is gone; `already_closed` sends no close request. `close_pending` means the window still exists, possibly because the application needs confirmation. `postcondition_unknown` cannot establish presence or absence. No prompt is answered and no unsaved work is discarded automatically. After timeout, cancellation or a lost transport, inspect fresh windows before deciding on another request. `timing.execution_ms` includes preparation, dispatch and verification after entering the desktop queue; it does not measure the user's chat send time.

`include_screenshot: true` requests an optional image. When the adapter explicitly refuses screenshots, the controller makes one fresh structured read without the image and reports `screenshot.status: "unavailable"`. Other errors remain errors. This read-only fallback never replays input. A returned `minimized` flag and `elements_complete` describe the native observation's availability.

## Atomic step: perform

Required fields:

| Field | Meaning |
| --- | --- |
| `device_id` | Optional configured device; default `local` |
| `pid`, `window_id` | Actual values returned by discovery |
| `selector` | Exact `{role, label}` from observed UI; must resolve to one enabled control |
| `operation` | `click`, `fill` or `scroll` |
| `value` | Required only for `fill`; replaces the complete value |
| `direction` | Required only for `scroll`: `up`, `down`, `left`, `right` |
| `by`, `amount` | Scroll granularity and 1..10 native units; default `line`, 1 |
| `expect` | Optional bounded native postcondition predicates |
| `readback` | `auto` (default), `window` or `target`; requests the feedback scope described below |

The complete step holds that desktop's queue through observation, unique resolution, one input and feedback. It does not hold a lock while the agent thinks between requests. Separate requests can be submitted concurrently:

```js
const results = await Promise.all([
  client.call('perform', {
    pid: windowA.pid, window_id: windowA.window_id,
    operation: 'click', selector: buttonObservedInA
  }),
  client.call('perform', {
    pid: windowB.pid, window_id: windowB.window_id,
    operation: 'fill', selector: inputObservedInB, value: completeText
  })
]);
```

These variables must come from actual discovery and observed controls. On one device the steps serialize. Supplying different `device_id` values allows different physical desktop executors to overlap. Configuring aliases for the same desktop does not create isolation. A shared application may have process-wide modal state: separate windows alone do not provide a business transaction boundary.

Indexed `click`, `fill`, and `scroll` remain available when the caller owns the current observation. Use `perform` when workflows may interleave observations.

## Feedback scope

The default `readback: "auto"` is selected by the plugin. Filled values and semantic text replacement/append use fresh control feedback where supported. A changed field identity, layout, availability or unconfirmed value triggers full-window feedback without replaying input. Clicks, scrolling, raw keyboard input and explicit postconditions keep full-window feedback. `readback: "window"` forces the previous full-window behavior; `target` remains an explicit option for known controls that stay in the same view.

An observation with `scope: "control"` contains one control and always has `elements_complete: false`: it cannot prove that another control is absent or describe a new page. Use `observe` or window readback after navigation, dialogs or any transition that needs a new view. Readback does not by itself prove a click completed the user's task.

Windows, macOS and Linux native adapters support target readback. If the original control disappears, the adapter returns fresh window state instead. Inspect the returned `scope`. Explicit `expect` checks use a fresh full observation: native adapters reuse that same observation after rechecking process identity and transport generation. Generic executors keep their verification-and-refresh path. Partial windows cannot prove global selector uniqueness.

## Keyboard

`keyboard` takes an exact `pid`, `window_id` and `operation`:

| Operation | Arguments |
| --- | --- |
| `key` | `key`, optional exact `selector` |
| `shortcut` | `keys` (1..5 key names), optional exact `selector` |
| `text`, `text_mode: "replace"` | `text` and exact field `selector`; semantic complete-value replacement |
| `text`, `text_mode: "append"` | `text` and exact field `selector`; requires a known current value |
| `text`, `text_mode: "insert"` | `text`, up to 4096 characters; no selector, uses that window's current input field |

Each operation uniquely resolves controls when applicable, dispatches once and returns fresh state while holding the device queue. `expect` is available as in `perform`. Semantic text values are limited to 65536 characters including appended content. There is no lock between separate shortcut and insertion calls: use one workflow per target and inspect current state.

`focus_policy` defaults to `auto`. Both `auto` and `background_only` send only background input on Windows, macOS and Linux. An unavailable background route ends the operation; no refusal, missing capability or timeout automatically escalates to foreground. Explicit `foreground` is reserved for tasks that permit focus. Under the default `task` policy the trusted MCP host authorizes the task, without additional application/action prompts. Under optional `prompt` policy, the native executor requests process-scoped application consent and separate consent for each foreground operation; declining the latter returns `FOREGROUND_APPROVAL_REQUIRED` with zero delivered input. Minimized targets remain minimized under the default policy.

Semantic replace/append does not request keyboard focus even under foreground policy. Raw insert/key/shortcut returns requested/actual modes without any automatic foreground fallback. A reported background route is delivery evidence, not proof that an application will never activate itself. Verify on the real OS and application. Focus-based delivery can temporarily activate a target and interfere with human typing; mouse noninterference is a separate contract.

## Outcomes

| Status | Interpretation |
| --- | --- |
| `verified` | A specific value, scroll-position or explicit postcondition check passed |
| `effect_observed` | UI state changed; the agent must confirm the intended outcome |
| `executed_unverified` | Input returned without sufficient evidence |
| `postcondition_unsatisfied` | An explicit check failed |
| `postcondition_unknown` | An explicit check was inconclusive |

`SELECTOR_NOT_UNIQUE`, `STALE_OBSERVATION`, unsupported capabilities and schema errors cause no deliberate input. Input errors, backend timeouts and cancellations after input began can leave effects. They are not permission to replay.

## Request cancellation

Standard MCP notification:

```json
{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":"the-original-request-id"}}
```

A queued cancelled request is skipped before input (`REQUEST_CANCELLED`). Cancelling after input begins reports `INPUT_RESULT_UNKNOWN`. A native command that has already begun may finish before cancellation is reported. Cancelling a request does not close the service, close other tasks, auto-approve a prompt or restore focus by switching windows. Its pending permission request is cancelled separately.

After a backend disconnect or startup failure, the next explicit call can reconnect. An in-flight failed request is not replayed. Observations from a previous connection are invalidated before input; obtain fresh state after reconnecting. Explicit client shutdown prevents reconnection.

Connection shutdown closes all work owned by that connection. Ending an executor session can affect the work attached to that session. Nothing provides exactly-once business execution or automatic compensation; after uncertainty, observe and reconcile.

## Boundaries

Normal user activity is allowed. Mouse movement, typing and switching between unrelated windows do not cancel a Stillhand request. The Windows scroll adapter checks whether its target acquires foreground/focus, rather than requiring the entire desktop to stay frozen. Its per-call checks sample before/after; acceptance monitoring must also inspect transient target activation events. If the user takes over the target itself, reconcile ownership before continuing that workflow. Quiet-control acceptance does not prove simultaneous human use.

Mouse tools cannot set foreground delivery or coordinates. `fill` uses a settable value, not keyboard/clipboard injection. Only `keyboard` exposes the focus policy above; it does not enable foreground mouse routes. Operator-owned device configuration is read at startup; tools cannot add devices or change approval policy. No network listener or remote pairing is implemented.

## Native adapters

The default local executor is built from this repository. Task authorization is delegated to the trusted MCP host by default. Set `STILLHAND_APPROVAL_POLICY=prompt` for additional native application/foreground approval requests. The policy is fixed at process startup; tool arguments cannot modify it. Process/window ownership is checked under both policies. OS accessibility/event-posting permissions remain required. No missing native capability triggers a fallback to an external control engine.

Windows uses UI Automation and Win32. macOS uses AX actions/value attributes and Core Graphics; background raw keys require the exact target to be the application's internal focused window. Linux uses AT-SPI for semantic actions and editable text; background raw keys require an unambiguous X11 window correlation. Wayland focus/event restrictions are not bypassed. Unsupported routes refuse before input; uncertain effects are never replayed.

Foreground keyboard focus may remain on the approved target; previous focus is not automatically restored. See [platform compatibility](COMPATIBILITY.md) for the distinction between CI checks and application-level verification.
