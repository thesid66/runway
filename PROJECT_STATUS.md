# Runway pilot status

## Completed
- Approved personal Windows Electron pilot with multiple project locations.
- Discovery, search, favourites, per-project selected scripts and persistent local settings.
- npm/pnpm/Yarn detection; foreground script start/stop/restart, duplicate prevention and concurrent runs.
- Local isolated desktop interface, live bounded logs, loopback URL links, folder shortcuts, tray lifecycle and safe quit.
- Removed-location active commands remain visible and controllable.
- Corrupt-settings preservation and explicit backup/reset recovery.

## Architecture and decisions
Electron/TypeScript; bundled renderer with Vite, main/preload with esbuild. No UI framework, remote service or runtime dependencies. Main owns filesystem and processes; narrow preload exposes typed actions. Scripts execute via installed Node and package-manager JS entry points, without shell interpolation of renderer parameters. Default project script is dev, start, then first available. Close hides to tray; explicit quit stops tracked foreground commands. User authorised implementation from the approved chat design. Independent backend implementation and design/security/code review used per supplied AGENTS instructions. No Git repository existed, so work stayed in the supplied empty workspace and no commits were made.

## Verification
- Build/typecheck pass.
- Backend tests pass: roots/exclusions/deduplication, settings/corruption, loopback URL checks, real npm server concurrency/duplicates/stop/restart/failures and released ports.
- Electron integration passes: multi-location picker substitution, search/favourite persistence, foreground script execution/log escaping, removed-location visibility, restart, sandbox/IPC denial, close-to-tray, cancel quit, stop-and-quit, port release and relaunch.
- Screenshots inspected at normal and minimum window sizes, no document overflow.
- Reported tray-destroyed timer error reproduced during quit; fixed by guarding tray lifecycle and cancelling pending status updates before destruction. Electron quit regression passes.
- Independent static security review found no exploitable command injection or IPC escape; hostile log rendering also covered by desktop test.
- Initial technical pilot: five backend tests, two Electron integration tests and one portable-executable test pass. Portable test verifies installed Node execution, HTTP response and released server port on quit.
- Independent Code Reviewer confirmed fixes for live-output focus and concurrent-location indexing. Stop failures remain active and block restart; concurrent stop requests share one cleanup operation. No blocking code-review findings remain.

## Remaining and next milestone
- Impeccable review and refinement completed before the next executable build: F1-F5/F7 verified by UX reviewer; F6 polite lifecycle DOM announcement verified by Electron test, actual screen-reader audio remains unverified.
- Refined source/build and desktop tests pass. Portable executable rebuilt after Impeccable refinement; packaged fixture HTTP/quit/port-release smoke passes. Launchers: `Runway.cmd` and `release/Runway/Runway.exe`.
- Yarn execution, external editor launching and per-project runtime versions are not verified/implemented.
- Detached/background processes, interactive commands, forced-exit recovery and durable logs are outside pilot scope. Existing project commands have not been executed automatically.
- Next: use the pilot with real selected locations, then refine based on actual workflow.

## Impeccable refinement
Dual independent assessment: UX review plus source/CDP detector. Initial expert heuristic score 23/40; no invented post-refinement score. Review saved in `.impeccable/critique/`. Dark/lavender identity retained. Increased text to 12-14px and control targets to 32-40px; prominent Run project with remembered native script selector; secondary scripts disclosed on demand; empty output collapsed; coherent clear-search recovery; optional task help; persistent dismissible errors; focus survives project/filter/disclosure updates; concise polite lifecycle announcements independent of log streaming. All 15 initial small-text warnings cleared on follow-up detector scan; one selected-list-row nested-card finding documented as a false positive. Pixel contrast could not be measured by the detector because its visibility check failed; actual NVDA/Windows scaling checks are unverified. Existing Electron integration uses an actual 1000x680 outer-window resize and verifies no document overflow.

Independent code review caught and confirmed the fix for a pending script-choice/Run race. Regression tests verify immediate Run is disabled during save and rejected choices restore the displayed/saved script consistently.

## pnpm lookup fix
Reported pnpm launch failure came from lookup assuming `pnpm.cjs` and `node_modules` directly beneath a PATH folder. Installed pnpm uses `pnpm.mjs` and portable Node has `bin` beside `node_modules`. Added those candidates without changing shell/IPC execution or installing packages globally. Four isolated PATH regression tests first reproduced the two missing layouts and now pass; all nine backend tests pass. A local pnpm Next.js project's dev script reached Ready on localhost:3000, then stopped with port released. Independent source review found no blocking issue. Build/typecheck and rebuilt portable npm/pnpm HTTP/quit/port-release tests pass. Packager retains a byte-identical runtime executable on code-only rebuilds to avoid unnecessary Windows image-file replacement; independently reviewed, with successful rebuild and smoke checks. User settings preserved; no global pnpm install required.

## Source repository
Initial source upload targets `https://github.com/thesid66/runway` on `main`. Dependencies, generated executables, test artifacts, local environment files and assistant metadata are excluded. Install/build instructions are in README.md. Historical implementation notes above describe the initial pre-Git work; local review artifacts are not part of the repository.

## Windows pilot release v0.1.0
Portable Windows x64 ZIP and SHA-256 checksum prepared for `https://github.com/thesid66/runway/releases/tag/v0.1.0`. Fresh runtime/app staging preserves the running local app. PE header verifies x64. Archive independently audited for complete runtime/UI/license files and absence of personal data. The ZIP was extracted to a path containing spaces; its actual executable passed both npm and pnpm HTTP/start/quit/port-release tests. Packaged tests accept `RUNWAY_EXECUTABLE` to reproduce this check against a specific executable. Download/extract/run instructions and requirements are documented in README and release notes. The pilot has not been separately code-signed.
