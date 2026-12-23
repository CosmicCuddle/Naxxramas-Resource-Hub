# Website Revamp — isolated discovery tools
Run only in an isolated checkout. No publication, installation, hosted workflow or remote write is performed by these tools.

Requires existing Node.js 22, Git, and (browser only) installed Playwright and Chromium.
From the repository root:
```sh
node tools/website-revamp/audit-baseline.cjs
node --test tools/website-revamp/audit-baseline.test.cjs
node tools/website-revamp/benchmark.cjs .
```
The archive checks read the pinned historical Git commit, not working-tree content. The browser harness reads the supplied checkout's actual files, intercepts requests, blocks external requests and service workers, and records five fresh-context trials per route and viewport (30 total). It measures local served bytes and elapsed readiness, not real network transfer or production speed. Route interception disables HTTP caching; warm-cache results, LCP, search latency, Optional Patches and detailed navigation/visual acceptance are not implemented yet. Missing files, page errors and overflow are reported for review, not silently treated as a pass. Do not compare runs across different browser/device conditions. The harness does not activate Admin or submit forms. No test result has been established merely by committing these files.
