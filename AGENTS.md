# Hotaru for Samsung TVs

A Samsung TV app that browses and plays a Plex server: the TV counterpart of the macOS app in `../hotaru`. `app.js` is the whole app, `index.html` its markup and styles, `package.json` the TizenBrew module manifest, `config.xml` the manifest of the standalone `.wgt` that Apps2Samsung installs, and `check.js` the app's one test. `scan.py` and `serve-markers.js` find and serve episodes' intros and credits (see Intros and credits). It runs two ways: as a TizenBrew module, or installed on its own through Apps2Samsung (see Publishing to the TV).

## Working here

- No framework and no build step. TizenBrew serves the repo's files as they are, through jsDelivr, and the `.wgt` zips the same files.
- Write for Tizen 4, which runs Chromium 56: no `?.`, `??`, object spread, `.at()` or trailing commas in calls in JS; no CSS grid, flex `gap`, `aspect-ratio` or `inset`.
- How the app looks and moves, and why, is in `DESIGN.md`. Its rules come from the Mac app's `../hotaru/DESIGN.md`, and the Plex API usage from its `src/plex.rs`: port from there before inventing.
- A `ponytail:` comment marks a deliberate shortcut and names its ceiling and the way past it.
- Run `node check.js` after changing anything it exercises: it covers the pure functions `app.js` exports.

## Intros and credits

Plex finds intros and credits only with Plex Pass, which the server doesn't have, so `scan.py` finds them and the app reads them from the NAS (`MARKERS` in `app.js`) for Skip Intro and Up Next. Run it on the Mac: `python3 scan.py` scans the shows listed in the NAS's `/Volumes/media/hotaru/shows.txt` and updates `markers.json` beside it; `python3 scan.py --check` after changing it. It reads the media share mounted at `/Volumes/media` and the Plex token from the Keychain (`hotaru-plex-token`), and keeps each episode's scan in `~/Library/Caches/hotaru-scan`, so a rerun only reads new episodes. The NAS serves the file with `serve-markers.js`, copied into that folder and started at boot by DSM's Task Scheduler. Scanning only reads the library.

## Testing in a desktop browser

Serve the repo with `npm run serve` and open `http://localhost:8081` at a 1920×1080 viewport. It has to be a `localhost` or `127.0.0.1` address: Plex Media Server answers CORS only for those and `https://app.plex.tv`, so from a LAN address such as `http://192.168.1.17:8081` every server check fails and sign-in ends in "No Plex server on this account answered". From another machine, tunnel the port (`ssh -L 8081:localhost:8081 <mac>`). TizenBrew serves the app from `http://127.0.0.1:8081`, so the TV is fine. The arrow keys, Enter, Escape (Back) and Space (play/pause) stand in for the remote. hls.js plays HLS where the browser can't.

## Testing a change on the TV

The `tv-dev` branch is a dev shell: a module that loads the app from the Mac's working copy, so a change needs no push, purge or install. Add it on the TV once as `fyrebase/hotaru-tizen@tv-dev`. Then serve the repo on the Mac with `npm run serve`, and open **Hotaru dev** on the TV; to see a change, save it, hold Back and open the module again. The shell writes the app into its own page, so it keeps TizenBrew's origin, which Plex answers CORS for. It expects the Mac at `192.168.1.17`; if that changes, edit `DEV` in the branch's `index.html`. On the owner's TV it loads, and keeps the main module's sign-in.

## Publishing to the TV

TizenBrew loads the module from `gh/<owner>/<repo>` through jsDelivr, which caches a branch for up to 12 hours. To see a change on the TV sooner, purge each changed file once, a few seconds after pushing: `https://purge.jsdelivr.net/gh/<owner>/<repo>/<file>`. Repeated purges get a file throttled (`"throttled": true`) for about half an hour, and purging while throttled seems to extend it. To test a commit at once, add the module pinned to it, `<owner>/<repo>@<sha>`, which jsDelivr has never cached; remove it afterwards.

The app also installs without TizenBrew, as a `.wgt` through `apps2samsung-cli`: `./deploy.sh` builds one from the working copy and installs it, and `./deploy.sh v0.2.0` installs a release's. It needs TV-Store open on the TV, with "Connect from Apps2Samsung" on in its Settings. Pushing a `v*` tag builds a release (`.github/workflows/release.yml`).

On the owner's TV, TizenBrew's autolaunch is off; if it's on, pressing Up repeatedly while TizenBrew starts skips it for that start. Holding Back in a running app returns to TizenBrew's menu; history.back() from the app doesn't. In the Module Manager, **Add GitHub module** adds `gh/` itself, so type only `fyrebase/hotaru-tizen`. The box saves when it loses focus, not on Enter. Enter on a module's card asks to delete it.

Running on the TV so far: sign-in, the libraries, D-pad navigation, HLS playback without hls.js, and HEVC MP4 played straight off the server: Dolby Vision profile 8 (Tuner) shows as Dolby Vision, smoothly. Not yet checked there: the media keys.

## Guardrails

- The Plex server is the owner's real library, shared with other people. Reads are safe. Leave marking watched or unwatched (`scrobble`, `unscrobble`) untested against it. Test progress reports (`/:/timeline`) and OpenSubtitles downloads only on the item the owner set aside for them, The Terminal List S1 E1: reports move its resume point and can mark it watched, and a download attaches and selects a subtitle track on the server for a few seconds before unselecting it. Searching OpenSubtitles only reads. Stop only the HLS sessions this app started.
- Sign-in goes through plex.tv/link; the chosen server's address and token live in the browser's `localStorage`. Keep the token out of files, commits and command output.
