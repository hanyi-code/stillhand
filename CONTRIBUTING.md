# Contributing to Stillhand

Contributions are welcome through issues and pull requests. Anyone can propose a change; maintainers decide what is merged. Contributions are made under the project's [MIT license](LICENSE). Follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

Search existing issues and pull requests. Open an issue before a large feature, dependency, public API change or new input route so its scope can be agreed on. Small bug fixes, tests and documentation corrections can go directly to a PR. English and Chinese reports are welcome.

Useful contributions include reproducible bug fixes, application compatibility improvements, platform coverage, clearer documentation and measured performance improvements. Keep one problem per PR. Avoid unrelated rewrites, generated local data and unsupported compatibility claims.

Report vulnerabilities privately using [SECURITY.md](SECURITY.md), rather than in an issue or pull request.

## Development

Fork the repository and create a topic branch from the latest `main`. Use Node.js 22+ and the platform prerequisites in the README. The Node runtime has no third-party npm dependencies.

```sh
npm test
npm run check
npm pack --dry-run
node tools/package-browser.mjs
python tools/package.py
```

For Linux adapter logic checks:

```sh
python3 -m unittest discover -s test -p 'test_linux_native.py'
```

The unit suite uses disposable stdio fixtures. CI also exercises isolated Linux desktop controls and real headless Chrome and Edge lifecycle flows, including persistent profiles and CodeMirror document/submission checks. Browser test assets are downloaded from a pinned package with integrity checks and are not runtime dependencies. Windows and macOS compile their native helper and check startup where applicable. Passing CI does not establish application compatibility on a real desktop. `npm run smoke` performs a local readiness check without application input; desktop permissions may be needed.

## Native input and concurrency changes

Cover the boundary being changed: exact process/window ownership, fresh handles, unique selectors, permissions, cancellation, result classification and cleanup. A regression test should reproduce the failure before the fix.

For native input changes, use a disposable application or document that you own. Verify the actual effect, target foreground/focus behavior, refusal paths and cleanup. Test with normal human activity on unrelated windows; do not require the user to freeze the desktop. Preserve silent defaults, host task authorization and the optional prompt policy.

For performance changes, state the workload, action count, preparation, execution/readback and cleanup costs. Compare equivalent workloads and include failures or untested cases. For scheduling changes, verify interleaved requests and cancellation across separate windows, not just elapsed time.

Raw UI trees, screenshots, focus traces, local configurations and acceptance reports belong in ignored `.artifacts/` directories or temporary storage. Do not commit or attach private desktop content. A PR can summarize results with versions, error codes and redacted reproduction steps.

## Open a pull request

1. Update your branch from `main` and keep the diff focused.
2. Explain the problem, resulting behavior and any API or compatibility impact.
3. Add relevant regression coverage and update the affected documentation.
4. Complete the PR template with checks actually run and any platform checks not run.
5. Wait for the Windows, macOS and Linux checks, then address review comments.

A passing check is necessary but is not an automatic acceptance decision. Maintainers may request changes, defer an idea or decline a change that does not fit the project. No response-time guarantee is implied. See [the maintainer guide](docs/MAINTAINING.md) for merge criteria.
