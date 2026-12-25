# Naxxramas unified Patch Notes — local review

Status: first read-only review accepted on Linux Chromium at commit `00561dadaf93908b297e0924113f58d4131acdd3`, workflow [51787524998](https://github.com/CosmicCuddle/Naxxramas-Resource-Hub/actions/runs/51787524998). Not a production release. Use the direct Node command at the verified commit; the Windows convenience launcher quoting correction is subsequent and not yet physically tested.

## Requirements

- Windows PC with Git for Windows and Node.js 22 or later already installed.
- Full Git checkout of the isolated development branch, including the pinned baseline history. GitHub's source ZIP is not sufficient for this assembler.
- No npm dependency installation is needed for the launcher. No credentials or administrator privileges are needed.

## Launch

After the exact review commit has passed the acceptance workflow, obtain a separate local checkout of that commit, not an existing production working directory. Open `tools/website-revamp/Start-Local-Review.cmd` by double-clicking. The script checks the prerequisites and starts the loopback server. When its terminal prints the LOCAL REVIEW ONLY URL, open that URL in a browser:

`http://127.0.0.1:18765/Naxxramas-Resource-Hub/patch-notes/`

Keep the terminal open while reviewing. Press Ctrl+C to stop. The temporary assembled site is removed during normal shutdown. Port 18765 must be available. For non-Windows users, the equivalent command from the full checkout is `node tools/website-revamp/local-review.cjs`.

## Review boundary

The launcher is read-only and listens on 127.0.0.1 only. It constructs its candidate from the pinned original Git blobs plus the isolated overlay; it does not modify the checkout or publish anything. Local preview does not activate the real public Easy Save editor. External resources and embedded applications are blocked by the preview CSP; external artwork may be absent. Do not enter real application or account information. External hyperlinks, if opened, can leave the local preview and are not part of this review. Historical downloads remain disabled in the unified archive. This is not yet the NAXX Patch Manager or the publication workflow.

The Windows launcher itself has not been physically executed on the owner's PC. Do not claim Windows-specific acceptance from Linux CI. Do not merge, publish, expose the server to the network or send Discord notices.
