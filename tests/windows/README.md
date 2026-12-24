# Testing on real Windows

`test.mjs` installs, uses, updates and uninstalls the app on one of GitHub's Windows machines.
It isn't run automatically, since it needs special builds:

1. Make a throwaway key: `npx tauri signer generate`. Never use the real one here.
2. Build version 1.9.0 and a pretend 9.9.9 with `npm run dist -- --config <file>`, where the
   file sets `version`, that key as `plugins.updater.pubkey`, the endpoint
   `http://127.0.0.1:4700/latest.json` with `dangerousInsecureTransportProtocol`, and
   `additionalBrowserArgs` of the window to `--remote-debugging-port=9222`, so that the test
   can click in it.
3. Push a branch `windows-test` with only `test.mjs`, `workflow.yml` as
   `.github/workflows/windows-test.yml`, both installers with their `.sig` files, and an
   installer of Kanji Daily 1.7.1 as `Kanji-Daily_1.7.1.exe`.
4. The log and screenshots appear in the branch `windows-test-results`. Delete both after.
