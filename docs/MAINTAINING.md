# Maintainer guide

This guide defines how contributions are evaluated and merged. Repository administration remains with the owner and explicitly authorized maintainers; public visibility does not grant write access.

## Triage

- **Bug:** obtain a minimal reproduction, versions and expected/actual behavior. Reproduce or identify the faulty boundary before accepting a fix.
- **Compatibility:** distinguish OS support, application support and successful input delivery. Request actual effect and focus evidence for a new input route.
- **Feature:** agree on the user problem, API and scope before a large implementation.
- **Performance:** require an equivalent baseline, workload size, complete operation costs and correctness checks.
- **Security:** redirect to private vulnerability reporting. Do not request secrets or private desktop captures in a public issue.

Prefer focused fixes, useful tests, accurate documentation and application support that preserves the project's operating boundaries. Defer speculative abstractions, broad rewrites, unnecessary dependencies and unverified claims. Explain a decline in terms of scope, correctness or maintenance cost.

## Merge gate

Before merging, confirm:

1. The problem and behavior are clear, and the change belongs in the project.
2. The full diff has been reviewed, including native code, workflows, dependencies and generated files.
3. Exact targeting, consent, silent defaults, cancellation and uncertain-result handling remain correct.
4. Relevant regression coverage passes. Native changes include application-level evidence for affected routes; untested platforms are explicitly identified.
5. All required Windows, macOS and Linux checks pass against the current base. Review discussions are resolved.
6. Documentation and version changes are consistent; no credentials, local paths, private traces or unrelated files are included.

Treat a contributor's code, workflow changes and attachments as untrusted until reviewed. Do not run submitted desktop automation against personal applications or data. Never give a fork PR access to secrets or a personal desktop to make its checks pass.

## Merge on GitHub

1. Open **Pull requests**, select the PR and read its problem statement.
2. Review **Files changed** and **Checks**. Passing CI does not replace reviewing behavior or testing native effects.
3. Request changes for a specific issue, or approve an external contribution once it meets the merge gate. Resolve discussions only after the issue is addressed.
4. Use **Squash and merge** with a clear title and concise description. Keep contributor attribution; credit relevant co-authors.
5. Delete the merged topic branch when offered. Verify `main` checks after the merge.

The baseline protection for `main` requires a PR, passing checks, a current base and resolved conversations; it blocks force pushes and deletion, including ordinary administrator pushes. While the owner is the sole maintainer, a second person's approval is not a required check, so owner-authored PRs remain mergeable. External contributions still receive a maintainer review before merging. Revisit required approval counts when another trusted maintainer joins.

## Releases

- Release deliberately from reviewed `main`; CI must not publish on a contributor's request.
- Verify the changelog and matching package, server, browser extension and optional plugin versions.
- Update the English and Chinese READMEs, browser/native setup, API, compatibility guide, examples and skill instructions with each relevant behavior change. Check that documented commands name files that exist and distinguish desktop setup from automatic Linux headless setup.
- Run tests, `npm run check`, `npm pack --dry-run`, `node tools/package-browser.mjs` and `python tools/package.py`; inspect archive contents.
- Confirm native prerequisites, the configured authorization policy and actual effects for the routes claimed in release notes.
- Build source and extension archives from the reviewed release revision. Check archive contents, checksums and GitHub assets, and confirm the published latest release matches the intended version. Preserve historical tags and their versioned files.
- Publish only to accounts and registries the owner controls. Keep release notes user-facing: changes, migration instructions and known compatibility limits.
- Keep credentials, private acceptance records and internal development notes out of commits and release assets.

For an urgent regression, open a focused revert PR and run the required checks. Avoid weakening protection or bypassing checks as a routine release process.
