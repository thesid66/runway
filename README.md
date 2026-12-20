# Runway

A personal Windows desktop app for finding local Node.js projects and running their package scripts.

## Open the pilot

[Download Runway v0.1.0 for Windows x64](https://github.com/thesid66/runway/releases/download/v0.1.0/Runway-0.1.0-windows-x64.zip), choose **Extract All**, then open the extracted `Runway` folder and double-click `Runway.exe`. Keep the whole folder together; the executable needs its neighbouring files. No source build or administrator access is required to open the app. Node.js and the project's package manager are required to run project commands.

Release notes and checksums: [v0.1.0 Windows pilot](https://github.com/thesid66/runway/releases/tag/v0.1.0).

To build from source instead, run `npm install` followed by `npm run package`, then open `release/Runway/Runway.exe` or the root `Runway.cmd` launcher. Generated executables are excluded from the source repository.

1. Select **Add location**. Select one or several folders containing your projects. Add more locations whenever needed.
2. Select a project, choose its usual script and press **Run project**. Your script choice is remembered. Expand **Other scripts** for additional commands.
3. Use the output panel to inspect logs, stop or restart commands, and open a detected local URL.
4. Use the star to favourite projects; **Ctrl+K** focuses search.
5. Closing the window keeps Runway in the Windows notification tray. Click its tray icon to reopen it. Right-click the icon and choose **Quit Runway…** to stop commands and exit.

Output opens when you start a command; **Hide output** makes more room for projects. **How do I run a project?** provides optional guidance. Search results include an explicit **Clear search** action. Errors remain visible until dismissed.

**Rescan locations** discovers new projects and refreshed scripts. **Manage locations** removes locations from the index without deleting files or stopping running commands. Running commands remain visible in **Running**, including projects outside the current index.

## Requirements and pilot limits

- Windows 10/11 x64 and installed Node.js/npm available through PATH. Restart Runway after changing PATH. No Node.js is bundled for executing projects.
- npm and pnpm execution are tested, including pnpm's modern `.mjs` entry point and portable Node installations. Yarn/Corepack execution is not yet verified on this computer. Version selection from `packageManager` is delegated to the installed package manager; Runway does not install requested versions.
- Projects need their dependencies already installed. Runway never installs dependencies automatically.
- Commands run as your Windows account, with the same filesystem/network permissions as commands you run yourself. Add trusted projects. The application itself does not edit project files; scripts you run may create or modify files.
- Commands must stay in the foreground. Scripts that deliberately detach/background a server or use an external process manager are unsupported; their background processes may outlive the tracked command. Normal npm development-server process trees are stopped using Windows `taskkill /T`.
- Output is a bounded, non-interactive text log (latest 200,000 characters per run). Run history is kept for the app session. There is no terminal input, disk log archive, automatic dependency installation, runtime switching, startup-on-login, or cloud service.
- A detected localhost URL comes from command output; it does not prove server readiness. Failed commands retain their output and exit code. Port conflicts are reported through the command's output; Runway never kills an unrelated listener.
- Graceful quit stops tracked foreground commands. Forced termination, system shutdown and application crashes do not guarantee child cleanup. Settings survive relaunch, but running-process state is not restored.

Settings are saved in `%APPDATA%\Runway\settings.json`. Corrupt settings are preserved; the app offers a confirmed backup-and-reset action.

## Development

```powershell
git clone https://github.com/thesid66/runway.git
cd runway
npm install
npm run dev
```

`npm run dev` builds the app and opens Electron. After source changes, quit and rerun it. `npm start` opens the last build.

If npm blocks Electron's download install script, run `node node_modules/electron/install.js` before starting.

```powershell
npm run build
npm test
npm run test:desktop
npm run package
npm run test:packaged
```

The packaging script creates `release/Runway/Runway.exe` from the installed Electron distribution and bundled app code. The pilot is unsigned and intended for local use. Quit the packaged app before rebuilding that folder.

Tests create temporary fixture projects and never execute scripts in your existing projects. The desktop test substitutes directory-picker results in development mode; the shipped app always uses the real Windows picker. Screenshots are saved under `test-results/`.

## Structure

- `src/main/catalog.ts`: discovery and package-manager detection.
- `src/main/settings.ts`: validated persistent settings and atomic writes.
- `src/main/runner.ts`: script execution, output capture, Windows process cleanup.
- `src/main/index.ts`: desktop lifecycle, tray and validated IPC handlers.
- `src/preload.ts`, `src/shared.ts`: isolated typed desktop bridge.
- `src/renderer/`: local interface and styles.
- `tests/`: discovery/settings, real process and Electron integration tests.

Source repository: [thesid66/runway](https://github.com/thesid66/runway).
