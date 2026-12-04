# Browser companion

Stillhand Companion adds background page actions for Chrome, Edge and Firefox. The MCP server, extension, native messaging host and local IPC protocol are part of this repository. Browser tools work independently of OS accessibility permissions.

## Install

Use Node.js 22 or newer. From an extracted Stillhand package, run:

```sh
node tools/install-browser.mjs --install
```

The installer registers the native messaging host for the current user on Windows, macOS or Linux and prints the extension directories. It backs up existing host manifests and keeps versioned application files. It does not change your browser profile, enable remote debugging, or install an extension into a browser automatically. `STILLHAND_BROWSER_HOME` can select the installation directory; use the same setting for the MCP server.

- **Chrome:** open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the printed `chromium` directory.
- **Edge:** open `edge://extensions`, enable Developer mode, choose **Load unpacked**, and select the same `chromium` directory.
- **Firefox:** the generated `firefox` directory has a Firefox-specific manifest. For development, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select its `manifest.json`. Temporary add-ons are removed on browser restart. Persistent installation in regular Firefox requires a Mozilla-signed package; an unsigned source archive is not a signed release.

The extension popup reports the native host connection. Connect once after installation if necessary. The extension follows your browser's site permissions; file URLs additionally require browser-granted file access. Browser store publication and signing are separate from publishing source code on GitHub.

## Use

1. Call `browser_tabs` and choose the exact `profile_id` and `tab_id` from the discovered browser tabs.
2. Call `browser_observe` for that tab. Optional `frame_id` selects a specific frame, defaulting to the main frame.
3. Call `browser_action` with the observation's `document_id`, `observation_id` and an `element_id`. Operations are `click`, `fill` and `scroll`. Reuse the fresh observation returned by an action for the next step.

No browser activation, tab-selection, pointer or keyboard-focus APIs are used for page actions. Inactive tabs and minimized browser windows retain their state. Filling standard text fields uses native DOM value setters and input/change events; it does not type into the system keyboard or clipboard. Scroll units are 40 CSS pixels for `line`, or the selected element's viewport size for `page`, multiplied by `amount` (1–10).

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

This generates separate Chromium and Firefox source directories under the ignored build output directory. Both use the same page action engine; background manifests and native host allowlists differ. Native messaging installation paths are covered by cross-platform checks. Real application validation and CI browser fixtures are distinct from universal site compatibility.
