# Platform compatibility

Stillhand includes native adapters for Windows, macOS and Linux. Input routes depend on the OS, accessibility provider and target application. The project does not claim that every human action can be reproduced silently in every application.

| Platform | Interfaces | Important limits |
| --- | --- | --- |
| Windows | UI Automation and targeted Win32 messages | Background input requires an admitted application/control route. Generic providers that can activate a window are refused when no silent route is available. |
| macOS | Accessibility and Core Graphics | Requires OS permissions. Background raw keys require exact window correlation and the application's internal focused window/control. |
| Linux | AT-SPI and targeted X11 events | Requires an active accessibility session. Raw background keys depend on X11 correlation and application event acceptance; Wayland restrictions are respected. |

## Browser pages

Chrome and Edge page actions use the [companion extension](BROWSER.md), with shared DOM code and one Chromium package for both browsers. Contenteditable inputs expose DOM evidence, not an application-model guarantee; application persistence requires a separate save and readback check. EditorKit-style block editing is an experimental runtime-contract adapter, tested with isolated model fixtures. Private Feishu/Lark interfaces and application persistence require validation on the intended version; there is no blanket compatibility claim. Native browser observation is separate from page input. Browser pages do not require OS accessibility permission; internal browser pages, native dialogs and trusted hardware-event requirements are outside this adapter.

Linux servers without a graphical session can use the managed headless browser setup in the [browser guide](BROWSER.md#linux-servers-without-a-display). This mode manages Chrome or Edge and its dedicated persistent profile; native desktop applications still require a graphical accessibility session.

## Window and focus behavior

Default operations do not deliberately activate, show or restore a target window to make it accessible. Minimized, hidden or unavailable controls may be refused. Keyboard `auto` and `background_only` never escalate to foreground. Explicit foreground keyboard input is available only when the authorized task permits focus. Optional `prompt` policy additionally asks for that operation.

`close_window` uses native window lifecycle requests rather than control input, so minimization does not itself prevent normal closure. It does not accept save/discard prompts or force process termination. Applications may refuse closure, hide to the tray, or open their own confirmation dialog; only disappearance of the selected native window counts as confirmed closure.

Accessibility providers and application callbacks can have their own side effects, including opening dialogs or changing focus. An unexpected effect must be inspected; uncertain input is not retried automatically. Avoid simultaneous human and agent edits to the same application or shared dialog.

## Verification levels

CI covers protocol, scheduling, policy, native compilation and adapter logic on Windows, macOS and Linux. Linux browser fixtures run real Chrome and Edge without a display and cover installation, shared manager ownership, page actions, persistent profile data, process recovery and idle restart. CodeMirror 5 fixtures also verify document replacement, form submission and refusal paths. A separate Linux GTK/AT-SPI fixture exercises selected native desktop routes.

Windows has been exercised with selected native controls and browser routes. macOS tests compare batched AX fields with the individual-read fallback without granting OS permissions. These checks establish the covered fixtures, not arbitrary applications, websites, editors or hardware configurations. Native application and focus behavior still require validation in the intended desktop environment.

When reporting compatibility, include the OS, application and versions, action, result and whether target focus changed. Keep private traces and desktop content out of public reports. See [CONTRIBUTING.md](../CONTRIBUTING.md) for native input validation requirements.
