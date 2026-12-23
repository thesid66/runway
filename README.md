# Runway

[![Windows x64 pre-release](https://img.shields.io/badge/Windows_x64-v0.1.0_pre--release-c2b5f4)](https://github.com/thesid66/runway/releases/tag/v0.1.0)
[![Downloads](https://img.shields.io/github/downloads/thesid66/runway/total)](https://github.com/thesid66/runway/releases)
[![MIT License](https://img.shields.io/badge/license-MIT-94d7b4)](LICENSE)

Run npm and pnpm scripts across local Node.js projects from one Windows app. Start your frontend and API side by side, follow live output, and restart either one without switching terminal tabs.

## Download

**[Download Windows x64 — v0.1.0](https://github.com/thesid66/runway/releases/download/v0.1.0/Runway-0.1.0-windows-x64.zip)**

[Release notes](https://github.com/thesid66/runway/releases/tag/v0.1.0) · [Checksum](https://github.com/thesid66/runway/releases/download/v0.1.0/SHA256SUMS.txt) · [All releases](https://github.com/thesid66/runway/releases)

**Extract All → open Runway folder → run Runway.exe.** Keep all extracted files together. No installation or source build required.

## Runway in action

Watch the API and storefront start together, then see the API restart while the storefront keeps running (21 seconds, silent).

https://github.com/user-attachments/assets/b78e485d-15e4-40e0-a6eb-2fbf08c3d707

<details>
<summary>View a screenshot of both projects running</summary>

![Runway showing multiple projects running together and live script output](docs/runway.png)

</details>

## Requirements

- Windows 10/11 x64.
- Node.js and your project's package manager on **PATH**.
- Project dependencies already installed.

## Features

- Multiple project folders, search, and favourites.
- Concurrent scripts, live output, stop, and restart.
- Folder/local URL shortcuts and saved preferences.
- Windows tray operation.

## Command and package-manager support

Runway lists scripts from `package.json`: `dev`, `start`, `build`, `test`, `lint`, and custom names.

| Tool / command | Status |
| --- | --- |
| `npm run <script>` | **Verified** |
| `pnpm run <script>` | **Verified** |
| `yarn run <script>` | Implemented; unverified |
| Corepack-managed pnpm/Yarn | Limited lookup; unverified |
| `bun run <script>` | Not implemented |
| Direct `node`, `npx`, `npm exec`, `pnpm exec/dlx`, `yarn dlx`, `bunx`, or shell commands | No standalone launcher; use a project script with the required tools installed |

Detection: `packageManager` declaration → pnpm/Yarn lockfile → npm default. Tool versions come from your installed package manager.

**Future candidates:** Bun, broader Yarn/Corepack support, standalone package-manager executables, custom commands, and Node-version selection.

## Getting started

1. **Add location:** select your project folders.
2. Select a project and script → **Run project**.
3. Check **Output**; use **Open local URL**, **Stop**, or **Restart**.

<details>
<summary>See the project picker and script controls</summary>

![Runway project list and script selection before starting a command](docs/projects.png)

</details>

**Ctrl+K:** search. **Star:** favourite. **Rescan:** refresh projects/scripts. Removing a location does not delete files or stop commands.

**Close window:** keep running in the tray. **Tray → Quit Runway:** stop commands and exit.

## Troubleshooting

| Problem | Action |
| --- | --- |
| Tool not found | Check installation/PATH, then quit from the tray and reopen. |
| Project missing | Check `package.json` and the selected folder; rescan. |
| Command fails | Read its output; check dependencies and the same command in a terminal. |
| Port busy | Stop the relevant command or change its port. |

## Pilot limits

- Foreground, non-interactive scripts only. No dependency installation or Node-version switching.
- Logs/history last for the current session. Commands are not restored after relaunch.
- Local URL detection does not guarantee server readiness.
- Forced exit may leave child processes running. Use **Quit Runway**.
- Unsigned pilot; Windows may display a security prompt.

Settings: `%APPDATA%\Runway\settings.json`. Scripts use your Windows account's permissions; launch trusted projects only.

## Build from source

<details>
<summary>Setup and developer commands</summary>

Windows x64; Node.js **22.12+** and npm.

```powershell
git clone https://github.com/thesid66/runway.git
cd runway
npm ci
npm run dev
```

`npm run dev` builds once; quit and rerun after edits.

| Command | Action |
| --- | --- |
| `npm run typecheck` | Type checks |
| `npm test` | Backend tests |
| `npm run build` | Compile app |
| `npm run test:desktop` | Electron tests |
| `npm run package` | Create `release/Runway/Runway.exe` |
| `npm run test:packaged` | Test packaged app; requires npm and pnpm |

Quit the packaged app before rebuilding. If Electron is missing after installation, run `node node_modules/electron/install.js`.

</details>

## Feedback and licence

[Report a bug or suggest a feature](https://github.com/thesid66/runway/issues/new). For bugs, include your Windows, Node.js and package manager versions, steps to reproduce, and relevant output with secrets removed.

Released under the [MIT License](LICENSE).
