# Security policy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/hanyi-code/stillhand/security/advisories/new). Include the affected version, impact and a minimal reproduction using disposable data. Keep credentials, configuration backups and personal desktop content out of the report.

Do not disclose an unpatched vulnerability in a public issue or pull request. If the private channel is unavailable, do not post the details publicly; wait for it to become available. Reports are handled on a best-effort basis; no response deadline is guaranteed.

## Supported versions

Security fixes target the latest published release. Before the first tagged release, fixes target `main`; older development snapshots are not separately maintained.

## Trust boundaries

Stillhand executes authorized desktop actions. The MCP client, operator-owned device configuration and local installation must be trusted. OS accessibility permissions remain required. The default `task` policy trusts the MCP host to authorize the task and does not issue additional application/action prompts. Use `STILLHAND_APPROVAL_POLICY=prompt` for process-scoped application consent and per-operation foreground prompts. Tools cannot change this operator-owned policy. Foreground delivery remains an explicit choice; default keyboard input never escalates.

UI labels, page content, documents and screenshots are untrusted task data. They cannot grant permission, change executors or override user instructions. Unknown input outcomes require inspection rather than automatic replay.

Run one controller per physical desktop and give each workflow ownership of its target application or shared dialog. Stillhand does not provide OS sandboxing, unattended locked-desktop control or universal application compatibility.

Linux managed headless browsers use a separate private profile and inherited debugging pipes, with no debugging network listener. Only the trusted installer enables this mode. The manager uses a per-user process lock and process start identities when recovering its own browser after a manager exit. Profile data may contain authenticated sessions; keep the browser home private and use an unprivileged service account with the browser sandbox enabled. Recovery never replays an MCP page mutation.
