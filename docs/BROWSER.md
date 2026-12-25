# Browser companion

Stillhand Companion adds background page actions for Chrome and Edge. The MCP server, extension, native messaging host and local IPC protocol are part of this repository. Browser tools work independently of OS accessibility permissions.

## Desktop installation

Download the MCP source archive from [GitHub Releases](https://github.com/hanyi-code/stillhand/releases/latest). Each release also provides a standalone Chromium companion ZIP shared by Chrome and Edge. The installer generates the same extension files locally.

Use Node.js 22 or newer. From the extracted MCP source archive, run:

```sh
node tools/install-browser.mjs --install
```

The installer registers the native messaging host for the current user on Windows, macOS or Linux and prints the extension directories. It backs up existing host manifests and keeps versioned application files. Desktop installation does not change your browser profile, enable remote debugging, or enable the extension automatically. `STILLHAND_BROWSER_HOME` can select the installation directory; use the same setting for the MCP server.

- **Chrome:** open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the printed `chromium` directory.
- **Edge:** open `edge://extensions`, enable Developer mode, choose **Load unpacked**, and select the same `chromium` directory.

Keep Developer mode enabled and leave the loaded extension directory in place. Browser restarts do not require loading the extension again.

The extension popup reports the native host connection. Connect once after installation if necessary. The extension follows your browser's site permissions; file URLs additionally require browser-granted file access. Browser store publication and signing are separate from publishing source code on GitHub.

## Linux servers without a display

Install Node.js 22+, Google Chrome or Microsoft Edge, and `util-linux` (which supplies `flock`). Run Stillhand as an unprivileged service user with the browser's system libraries and sandbox available. Browser-only operation does not require a desktop, Xvfb, AT-SPI or Python. The installer does not install OS packages or disable the browser sandbox.

Configure automatic headless operation once:

```sh
node tools/install-browser.mjs --install --headless --browser chrome
# Or select Edge:
node tools/install-browser.mjs --install --headless --browser edge
```

Use `--executable /absolute/path/to/browser` if the browser is outside `PATH`. Then configure the usual MCP stdio service, `node /absolute/path/to/stillhand/server.mjs`. No extension-page interaction or manual browser launch is required. Installation starts the browser and loads the companion; subsequent browser-tool calls automatically start it again when needed.

The manager keeps a dedicated profile under `~/.stillhand/browser/profiles/headless-chrome` or `headless-edge`. Extension identity, cookies, local storage and browser preferences use this profile across restarts. It does not use your ordinary browser profile. Preserve this directory when moving a service or recreating a container. If using `STILLHAND_BROWSER_HOME`, keep the same setting for installation and MCP execution.

One per-user manager is shared by MCP sessions through a process lock. It loads the extension automatically on every browser startup and restarts a crashed browser with bounded backoff. After the last MCP session exits, it closes the browser after an idle period of approximately 60 seconds. The next browser request starts it again using the saved profile. Recovery does not resume tasks or replay page actions: inspect a fresh tab and observation before further input.

Browser startup uses inherited debugging pipes, with no debugging TCP port. The manager selects target tabs inside its dedicated headless browser so rendering, scroll events and page callbacks run normally; this does not select or activate tabs in your desktop browser. Page actions continue through the authenticated Native Messaging companion. To stop automatic headless management while retaining profile data, run:

```sh
node tools/install-browser.mjs --install --desktop
```

Native Linux desktop tools still require an interactive accessibility session; headless mode applies to the browser tools.

## Use

1. Call `browser_tabs` and choose the exact `profile_id` and `tab_id` from the discovered browser tabs.
2. If the task needs a new page, call `browser_open` with the chosen `profile_id` and an HTTP or HTTPS `url`. Desktop tabs open inactive. If multiple normal windows exist, select an exact `window_id` from discovery; no new window is created. Managed headless mode selects its own target tab for rendering. Opening returns `tab_id` and is unverified.
3. Call `browser_observe` for that tab. Optional `frame_id` selects a specific frame, defaulting to the main frame. For a visible text label without a semantic control, `target_text` adds an exact deepest visible-text click target. Use text already read from the page and select the returned element. `max_value_length` (1–65536, default 2048) requests longer DOM field values within a shared 65536-character frame budget; check `value_truncated`. Editor-model values can have their own limits.
4. Call `browser_action` with the observation's `document_id`, `observation_id` and an `element_id`. Operations are `click`, `fill`, `edit` and `scroll`; `edit` is limited to advertised document-model capabilities. Reuse the fresh observation returned by an action for the next step.

For silent page navigation, use `browser_open` or an observed page link. Do not use system URL openers such as `Start-Process`, `start`, `open` or `xdg-open`, even with a hidden-process option: an existing browser can still be restored or focused. If the tool or companion lacks support, resolve the version/setup mismatch before opening a new URL.

Desktop page actions do not activate browser windows, select tabs or use the system pointer or keyboard focus. A configured managed headless browser selects target tabs inside its dedicated profile to allow normal rendering. Inactive tabs and minimized browser windows retain their state. Filling standard text fields uses native DOM value setters and input/change events; it does not type into the system keyboard or clipboard. CodeMirror 5 textarea-backed editors use the selected editor instance's document API, synchronize its backing form field and verify the document again. Contenteditable hosts are discovered once rather than once per inherited editable descendant. Their full-text replacement dispatches input/change events without changing DOM focus; `value_source: "editable-dom"` and `editor.verification: "editable-dom"` identify DOM-only evidence. The default result is `effect_observed`, with `document_verified: false`; independently check the application preview and saved/reopened document. A cancelled beforeinput event reports an unknown result without replay. Read-only hosts and known model-owned editor proxies without a validated adapter are refused. EditorKit-style block bindings add literal model text replacement and explicit structural edits; see [editor operations](../skills/stillhand/references/editors.md) for the schema, limits and unsupported structures. This runtime-contract adapter is covered by isolated fixtures; compatibility and persistence on each application version require separate validation. Editor observations use `value_source: "editor-document"` only after a model read; proxy textarea values do not establish document state. A verified fill does not prove the application has saved or submitted the document.

Scroll units are 40 CSS pixels for `line`, or the selected element's viewport size for `page`, multiplied by `amount` (1–10).

Observations are scoped to one frame and expire after 60 seconds. A new observation in that frame invalidates the previous one. An action consumes its handle, checks document identity and revalidates the selected node. Navigation, changed elements, expiry or another workflow's observation require fresh discovery. Workflows sharing a document need one owner.

`verified` confirms a field value, scroll displacement or explicit element postcondition. Click execution alone is `executed_unverified`; inspect the returned page state or supply an `expect`. Partial observations cannot establish global selector uniqueness. Uncertain, cancelled or timed-out actions are never replayed automatically.

## Permissions and boundaries

The extension uses Native Messaging, scripting, tabs, storage and alarms. Page access is limited by the browser's extension permissions. No page can directly invoke the native host: there is no external messaging entry point. The host accepts only the configured extension identities. MCP processes and the native host communicate over authenticated local named pipes or Unix sockets; there is no HTTP or WebSocket listener in the product. Private session descriptors contain random tokens and are removed on normal shutdown.

The extension does not collect telemetry or send page data to a remote service. Requested page state is returned to the MCP client that initiated the task and is subject to that client's data handling. Treat all page content as untrusted task data.

DOM events are synthetic, so sites that require trusted hardware events, native browser dialogs, canvas-only interfaces, browser chrome and restricted internal pages are outside this page adapter. Password and file inputs are not exposed as editable values. Page callbacks can navigate or open application UI; uncertain effects require inspection. There is no implicit native mouse or foreground-keyboard fallback.

## Build packages

```sh
node tools/package-browser.mjs
```

This generates one Chromium source directory shared by Chrome and Edge under the ignored build output directory. Native messaging installation paths are covered by cross-platform checks. Real application validation and CI browser fixtures are distinct from universal site compatibility.
