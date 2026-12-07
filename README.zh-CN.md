# Stillhand · 稳手

通过 MCP 在 Windows、macOS 和 Linux 上进行后台桌面自动化。

[English](README.md) · [API 文档](docs/API.md) · [贡献指南](CONTRIBUTING.md)

Stillhand 让 MCP 客户端发现应用窗口、读取控件、点击、填写字段、滚动，并向指定窗口发送键盘输入。项目使用操作系统原生适配，将观察、定位、输入和回读安排在同一个排队步骤中。

## 默认后台执行

- 鼠标操作使用定向后台路线，不移动系统鼠标。
- 默认键盘输入保持后台；只有任务允许并明确选择前台输入时才使用焦点，不自动回退到前台。
- 不会为了访问目标而自动显示隐藏窗口或恢复最小化窗口。
- 默认沿用可信 MCP 宿主中的任务授权，不重复询问每个应用或动作。后台路线不可用时返回原因，结果不确定的输入不会自动重放。

控件兼容性取决于应用、桌面会话和系统权限。支持某个操作系统不等于兼容该系统上的所有应用，详见 [平台兼容性](docs/COMPATIBILITY.md)。

## 浏览器页面

[Stillhand Companion 扩展](docs/BROWSER.md) 支持 Chrome 和 Edge，两者共用一份 Chromium 扩展包。需要打开新网址时调用 `browser_tabs → browser_open`，随后通过 `browser_observe → browser_action` 执行页面点击、文字替换和滚动。

- **桌面浏览器：**安装用户级本机主机，并一次性启用对应扩展；页面操作保留非活动标签页和最小化窗口的状态。
- **无图形界面的 Linux 服务器：**一次性配置[托管无头模式](docs/BROWSER.md#linux-servers-without-a-display)，后续自动启动浏览器、加载扩展并复用专用持久化配置。

普通文本字段、单选下拉框和 contenteditable 编辑宿主支持有界的 DOM 值回读；受支持的 CodeMirror 5 正文另有编辑器模型校验。应用保存或提交需要另外验证，详见[浏览器输入支持](docs/BROWSER.md#use)。

## 开始使用

需要 **Node.js 22+** 和支持 **MCP stdio** 的可信客户端。原生桌面工具另需已登录的交互式桌面。Linux 服务器可使用[托管的无头 Chrome 或 Edge](docs/BROWSER.md#linux-servers-without-a-display)，自动完成浏览器启动、扩展加载和独立配置持久化，无需图形界面。

| 平台 | 原生运行条件 |
| --- | --- |
| Windows | 系统 .NET Framework 4 编译器和运行时、UI Automation |
| macOS | Xcode Command Line Tools，以及辅助功能和事件投递权限 |
| Linux | Python 3、PyGObject、AT-SPI 2；受支持的 X11 键盘路线还需要 Xlib |

Windows、macOS 首次使用时从项目源码构建辅助程序并在本机缓存；Linux 使用系统辅助功能绑定。Stillhand 不会自动安装系统运行条件。

```sh
git clone https://github.com/hanyi-code/stillhand.git
cd stillhand
```

在所用 MCP 客户端的配置中加入以下服务，并将脚本路径替换为实际位置：

```json
{
  "mcpServers": {
    "stillhand": {
      "command": "node",
      "args": ["/absolute/path/to/stillhand/server.mjs"]
    }
  }
}
```

按客户端要求使用对应的配置格式，然后重启或重载 MCP 连接。原生应用从 `devices → windows → observe` 开始发现目标，浏览器页面从 `browser_tabs` 开始，仅执行你已在客户端授权的任务。如需额外的应用和前台操作审批，可设置 `STILLHAND_APPROVAL_POLICY=prompt`；该可选模式要求客户端支持 MCP elicitation。

可选的 [Stillhand skill](skills/stillhand/SKILL.md) 提供代理调用流程。[原生适配文档](docs/NATIVE.md) 说明权限、运行条件和自定义执行器配置。

## 工具

| 工具 | 用途 |
| --- | --- |
| `browser_tabs` | 发现已连接的浏览器配置和标签页 |
| `browser_open` | 在已有浏览器窗口中打开非活动标签页 |
| `browser_observe` | 读取页面内容和支持的控件 |
| `browser_action` | 对已观察的页面目标执行点击、填写或滚动 |
| `devices` | 检查已配置设备及原生环境就绪状态 |
| `windows` | 发现当前应用窗口 |
| `close_window` | 静默请求关闭窗口（包括最小化窗口），并核验关闭结果 |
| `observe` | 读取指定窗口的控件与状态 |
| `click` | 通过支持的后台路线点击指定控件 |
| `fill` | 替换字段完整值并回读核验 |
| `scroll` | 通过支持的后台路线滚动指定区域 |
| `perform` | 将观察、定位、操作和回读作为一个步骤执行 |
| `keyboard` | 向指定窗口发送按键、快捷键或文字 |

多任务使用 `perform`，传入确切窗口和来自实际观察的唯一选择器。同一桌面的完整步骤依次执行，不同物理设备各自排队。多个工作流共用应用或弹窗时，仍需一个工作流持有控制权。

`verified` 只表示某个明确检查通过，不代表整个业务任务完成。遇到不确定结果，应先读取当前状态再继续输入。目标选择、键盘策略、结果状态和取消机制详见 [API 文档](docs/API.md)。

## 参与贡献

欢迎提交问题报告、文档改进和范围明确的 Pull Request。提交前请阅读 [贡献指南](CONTRIBUTING.md)；安全漏洞按 [安全政策](SECURITY.md) 私密报告。

[更新记录](CHANGELOG.md) · [维护指南](docs/MAINTAINING.md) · [MIT 许可证](LICENSE) · [第三方说明](THIRD_PARTY_NOTICES.md)
