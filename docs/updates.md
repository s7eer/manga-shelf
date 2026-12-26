# Windows updates

Manga Shelf checks 15 seconds after startup and every six hours after that. Settings shows the current version, the **Check for updates automatically** preference, and **Check now**. The NSIS installation downloads updates in the background. **Restart now** closes the app through its normal save flow, installs the update, and reopens Manga Shelf. **Later** hides the banner and installs at the next normal quit. The portable app offers the release page where readers can download the new portable executable.

## GitHub Releases

1. Set `publish.owner` and `publish.repo` in `electron-builder.yml` to the public GitHub repository that will host the releases. With the placeholder values, update checks are unavailable. Each distributed build keeps the feed it was built with.
2. Bump the version in `package.json` and `package-lock.json`, for example with `npm version 1.0.1 --no-git-tag-version`. Use increasing versions and a matching release tag such as `v1.0.1`. Give `CHANGELOG.md` a section for it: what a person notices, at most eight points. The notes of the release say the same.
3. Run `npm run build -- --publish never`. Attach the setup executable, its blockmap, the portable executable, and `latest.yml` from `release/` to the GitHub release. Use the exact installer asset name from `files[0].url` in `latest.yml`. Name the blockmap asset after the installer with `.blockmap` appended.
4. Publish the release as the latest stable release. Whoever wants updates to install themselves takes the setup executable once. Readers on builds from before update support need a one-time installation of a build configured with the real feed.

See the [electron-builder publishing documentation](https://www.electron.build/docs/publish/).

## Self-hosting

Replace the `publish` block in `electron-builder.yml` with your HTTPS feed directory.

```yaml
publish:
  provider: generic
  url: https://downloads.example.com/manga-shelf/
```

Run `npm run build -- --publish never`. Upload the versioned installer, its blockmap, and the portable executable to that directory, preserving their names. Upload `latest.yml` from the same build last, so readers can download each file as soon as the manifest becomes visible. Keep old blockmaps available for differential downloads and configure `latest.yml` to revalidate frequently. Serve a release index at the feed directory URL for the portable app's **Open release page** button. [electron-builder auto-update documentation](https://www.electron.build/docs/features/auto-update/)

## Unsigned NSIS installers

This project ships unsigned Windows binaries. `win.verifyUpdateCodeSignature: false` configures the unsigned update path. In electron-builder 26 the generated `app-update.yml` omits the publisher name, so electron-updater 6 skips its Authenticode check. Windows can still present SmartScreen or elevation prompts when launching unsigned software. If you start signing releases, enable verification and configure the signing publisher before distributing the signed update build. [Windows signing documentation](https://www.electron.build/docs/features/code-signing/code-signing-win/)

The updater checks the installer's SHA-512 against the manifest. With Authenticode verification disabled, someone who can replace both the manifest and the installer can provide their own matching checksum. The HTTPS feed and the account allowed to publish releases are part of the trust boundary. Restrict publishing access to the people who build the app.

## The packaged app

`electronFuses` in `electron-builder.yml` turns off what only developers need: starting the exe as plain Node, `NODE_OPTIONS`, `--inspect`, and loading anything but an unchanged `app.asar`. Another program on the PC can then no longer run its own code under Manga Shelf's name.

Playwright's `electron.launch` attaches through `--inspect`, so it cannot start the packaged app any more. `tests/e2e/packaged-smoke.mjs` starts the exe like a person does, with `--remote-debugging-port`, and looks at its window over CDP: the shelf opens, a page of an archive and a page of a PDF are drawn, there are no errors, and the switches are really off. It brings its own books and user data.

```powershell
npx.cmd electron-vite build
npx.cmd electron-builder --win dir --publish never
node tests/e2e/packaged-smoke.mjs            # or: node tests/e2e/packaged-smoke.mjs "C:\path\to\Manga Shelf.exe"
```

Package from a checkout with its own `node_modules`. In a worktree whose `node_modules` is a link to another one, npm does not see through the link, electron-builder says `cannot find path for dependency`, leaves those packages out, and the app does not start.

Only what the main process loads while running (`electron-updater`, `js-yaml`) is listed under `dependencies` and lands in `app.asar`. React, pdf.js and the fonts are bundled into the window by `electron-vite build`, so they are `devDependencies`: 7 MB instead of 62.

## Local verification

Build the app with `npx electron-vite build` and run `node tests/e2e/auto-update.mjs` on Windows. The suite uses isolated user data, a loopback server, and a fake installer payload. Electron downloads and validates the payload. The test records the requested install and restart modes in a file.
