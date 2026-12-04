# Third-party notices

Stillhand's server, scheduling code and native adapter sources are distributed under the included [MIT license](LICENSE).

The browser companion uses browser-provided WebExtensions and Native Messaging interfaces. The native adapters use operating-system libraries and developer tools:

| Platform | System components |
| --- | --- |
| Windows | UI Automation, Win32 and .NET Framework |
| macOS | Accessibility, Core Graphics, Foundation, AppKit and system developer tools |
| Linux | AT-SPI, PyGObject and Xlib for supported X11 routes |

These components are installed separately. They are not bundled or relicensed by Stillhand; their licenses and notices are provided by their operating-system or distribution packages. No third-party desktop control engine is bundled.

Stillhand is an independent project and is not affiliated with or endorsed by the vendors of these platforms or the MCP clients that may use it.
