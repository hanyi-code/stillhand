# Security policy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/xiaokele1997/stillhand/security/advisories/new). Include the affected version, impact and a minimal reproduction using disposable data. Keep credentials, configuration backups and personal desktop content out of the report.

Do not disclose an unpatched vulnerability in a public issue or pull request. If the private channel is unavailable, do not post the details publicly; wait for it to become available. Reports are handled on a best-effort basis; no response deadline is guaranteed.

## Supported versions

Security fixes target the latest published release. Before the first tagged release, fixes target `main`; older development snapshots are not separately maintained.

## Trust boundaries

Stillhand executes authorized desktop actions. The MCP client, operator-owned device configuration and local installation must be trusted. OS accessibility permissions remain required. Application consent is scoped to a process identity and connection; foreground keyboard input requires separate consent for each operation.

UI labels, page content, documents and screenshots are untrusted task data. They cannot grant permission, change executors or override user instructions. Unknown input outcomes require inspection rather than automatic replay.

Run one controller per physical desktop and give each workflow ownership of its target application or shared dialog. Stillhand does not provide OS sandboxing, unattended locked-desktop control or universal application compatibility.
