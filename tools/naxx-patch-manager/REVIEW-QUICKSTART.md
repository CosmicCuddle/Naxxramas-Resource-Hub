# NAXX Patch Manager — local review quickstart

**Review only.** CosmicCuddle can test using invented example notes. Do not use real unpublished material or credentials yet. No publishing, Discord, client installation or server changes are available.

## Requirements
- Windows with a fixed NTFS Local AppData directory; ordinary non-elevated account.
- Already installed Git and Node.js 22 or newer.
- A separate Git checkout of the approved review commit with the pinned historical baseline. A source ZIP alone is not sufficient. Never use your existing website checkout or game server directory.
- Windows PowerShell 5.1. Respect existing execution policy; do not bypass it or elevate.

## Starting the review
After the maintenance record identifies a tested review commit, clone the named development branch into a new dedicated folder and detach at the exact approved commit. Keep Git history (no shallow clone). Verify the HEAD before launching. From that checkout open tools/naxx-patch-manager and double-click Start-Patch-Manager-Review.cmd. For preflight only, run the same CMD with argument check from a normal command window. The wrapper does not install software, change execution policy or elevate.

Open the printed loopback address in your browser, paste the one-time code from the local console (do not share it), and keep the console open. Use synthetic example changes only. Ctrl+C in the local console stops the server. Closing the tab does not stop the server. Reopen with a new code; saved revisions remain.

## Review tasks
1. Create an unused five-part test version, such as 99.0.0.0.1; do not publish or assign it as a real version.
2. Import a test heading and description, classify, save, and view the selected-patch and full-archive previews.
3. Try undo/redo, revision review, and unfinished input recovery. Close and restart to verify the draft is retained.
4. Report confusing controls or any error, but redact access codes and actual unpublished notes. Do not send workspace data or credentials.

## Safety and recovery
The review workspace is a dedicated NAXX-Patch-Manager-Review folder under Local AppData. No edits are made to the live website. Existing unsafe permissions or interrupted writer locks cause refusal; do not manually bypass these checks. Nothing is automatically deleted on exit. Do not share, sync or commit the workspace. Do not manually remove locks while a process may still be active. Do not remove the review folder until its contents have been checked and the owner has approved deletion. If dependencies or policy block launch, report the message; no additional purchases or system-wide security changes are needed to continue development.
