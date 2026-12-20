# Runway pilot design

Approved in chat: personal Windows Electron app, multiple locations, project discovery, scripts, favourites, search, concurrent commands, live logs, stop/restart, local URLs, persistent settings and tray behaviour.

## Intent
Run local Node projects without opening terminals or navigating folders. No account or cloud service. Runway itself does not edit project files; scripts explicitly run by the user may create or modify files. Run under the current Windows account without elevation.

## Approaches
Electron chosen by the user over Tauri (additional Rust integration) and a browser dashboard with a separately managed local service. Use TypeScript, a bundled local interface and a privileged main process with a narrow isolated preload bridge.

## Interface
Sidebar: All projects, Running, Favourites, selected locations, Add location. Main: searchable project list and selected project's scripts. Bottom: selected run output, stop/restart/clear/open URL. Empty, scanning, missing runtime and failure states must be explicit. Proposed style: compact dark utility interface, readable typography, muted surfaces, green running indicators.

## Behaviour
Select multiple locations using the Windows directory picker. Scan recursively for package.json, excluding dependency/generated/hidden directories and symlinks. Deduplicate overlapping locations by canonical project path. A location is the discovery boundary, not a sandbox for scripts. Removal only updates the index; keep projects covered by another location and preserve active runs until stopped.

Read script strings from package.json; do not automatically run or install. Detect packageManager and lockfiles for npm/pnpm/Yarn. Use installed Node and package manager; show errors when missing. Default script: dev, then start, then first available; remember last selection.

Launch scripts in their folder, allow different scripts concurrently, reject duplicate active project/script runs. Capture bounded output and exit codes, distinguish starting/running/stopping/stopped/succeeded/failed. URL detection is an output hint, not readiness proof. Only open validated HTTP(S) loopback URLs in the external browser. No remote content in the app renderer. No arbitrary command text supplied through IPC. Refresh package scripts at launch.

Stop associated Windows process tree, await termination before restart. App close hides to tray; explicit quit offers stop-and-quit or cancel when running. Do not silently abandon child servers. Block removal while scanning. Persist locations/favourites/default scripts under app userData using atomic writes; corrupt settings show an error instead of silent overwrite.

## Pilot limits
No interactive terminal, automatic dependency installation, Node version switching, cloud sync or auto-starting projects. npm scripts inherit normal user account access. Package-manager shims and project lifecycle scripts execute as that user. Scripts must stay in the foreground; deliberately detached/background processes are unsupported. Forced termination or OS shutdown may leave child processes; running state is not restored after relaunch.

## Verification
Temporary fixture projects in two locations prove scan exclusions, overlap deduplication, script selection persistence and settings recovery. Real child HTTP fixture proves concurrent launch, duplicate prevention, logs, exit status, stop, restart and port release on Windows. Electron integration proves preload IPC, UI selection/search/favourites, location picker integration through test substitution, window close/tray and quit lifecycle. Build, typecheck, independent code/security review.

## User-directed usability refinement
Before the next executable, user requested Impeccable review and a friendlier interface. Preserve approved functionality and dark/lavender identity. Use readable 12-14px text and larger controls; prioritise a remembered script selector and Run project; disclose other scripts and help on demand; collapse empty output; provide explicit search clearing; preserve keyboard focus and announce lifecycle changes separately from logs. Review and rendered/regression verification precede rebuilding the portable app.
