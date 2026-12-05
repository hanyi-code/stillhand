# Native adapters

Stillhand's MCP server serializes each desktop's operations and communicates with platform helpers over private stdio. The default local adapter is built from this repository.

| Platform | Helper | System interfaces |
| --- | --- | --- |
| Windows | C# source compiled with .NET Framework | UI Automation and Win32 |
| macOS | Objective-C source compiled with the system SDK | Accessibility, Core Graphics, Foundation and AppKit |
| Linux | Python source using system accessibility bindings | AT-SPI and Xlib |

## Prerequisites and permissions

Use Node.js 22+ and an interactive desktop session. Windows needs the system .NET Framework 4 compiler/runtime. macOS needs Xcode Command Line Tools and the appropriate Accessibility/event-posting permissions. Linux needs Python 3, PyGObject and AT-SPI 2; supported X11 keyboard routes also use Xlib.

Windows and macOS helpers are compiled on first use and cached using a source digest. Linux loads system bindings. Missing prerequisites are reported; helpers are not downloaded and OS permissions are not granted automatically.

By default, `STILLHAND_APPROVAL_POLICY=task` delegates task authorization to the trusted MCP host, without extra application/action prompts. Set it to `prompt` to require additional process-scoped application consent and consent for every explicit foreground keyboard operation. Tools cannot change this policy. Target ownership, OS permissions and silent defaults remain enforced under either policy. Custom executors keep their own host-forwarded permission requests.

Exact selectors are resolved natively before input. Automatic feedback verifies filled controls directly and keeps full-window views for other actions and explicit postconditions. Public observe requests remain full-window observations.

Windows window-scoped keyboard requests without a control selector rely on dispatch-time native window validation. They retain full post-input observations and explicit postconditions; without a fresh pre-input baseline, execution alone is not reported as an observed effect.

## Input routes

All native adapters can refresh an exact observed control through its opaque token. They retain process/window identity and ancestry checks and mark control scope as incomplete window state. macOS batches AX attribute reads and falls back to individual reads when required. Linux refreshes AT-SPI metadata and reads each control's state set once per snapshot. Unavailable controls fall back to fresh window state.

- **Windows:** structured UI Automation targets with admitted native message routes for background controls. Browser page actions use the companion extension. Native Chrome and Edge page click/fill/scroll routes are refused; use the browser tools instead. Native list boxes use viewport-index messages in the persistent helper; page scrolling requires fixed item heights and multi-column/horizontal list routes are refused. Generic providers without an admitted silent route are refused in the background. Explorer UIItemsView scrolling uses native wheel notches (`by: "line"`); page granularity is not supported on that route.
- **macOS:** AX actions and values for semantic input. Background raw keyboard events require exact AX/native window correlation and the application's internal focused window/control. Named shortcuts use ANSI physical key positions; text uses Unicode events.
- **Linux:** AT-SPI for semantic actions and editable text. Raw background keys require an unambiguous X11 target and application acceptance of synthetic events. Wayland restrictions are not bypassed.

See [compatibility](COMPATIBILITY.md) for operating limits and [the API](API.md) for result handling. Targeted event delivery is not a universal guarantee about an application's own callbacks or focus side effects.

## Custom executors

The frontend advertises its tools through MCP `tools/list`. `node server.mjs --native-executor` exposes the lower-level stdio executor contract for operator-managed transports.

`STILLHAND_DEVICES_FILE` selects an operator-owned [device configuration](../examples/devices.json). `STILLHAND_PYTHON` can choose the Linux Python interpreter. Each configured device must represent a different physical desktop. Tools cannot add devices or change the configuration. Pairing, remote credentials and network transport setup are outside this project's scope.

## Interface references

[Microsoft UIA caching](https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/caching-in-ui-automation-clients) · [Win32 messages](https://learn.microsoft.com/en-us/windows/win32/winmsg/about-messages-and-message-queues) · [Apple Accessibility](https://developer.apple.com/documentation/applicationservices/axuielement) · [GNOME AT-SPI](https://docs.gtk.org/atspi2/)
