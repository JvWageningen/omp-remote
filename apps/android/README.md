# OMP Remote — Android

Installable Android app for omp-remote. It is a native shell around the
web app (`apps/web`) that the aggregator serves, so it has the same
functionality as opening omp-remote in a browser: sign-in (password and,
on HTTPS, passkeys), pairing, the live session list, prompting, tool
approvals, questions, new sessions, model/effort changes, and Web Push
enrolment.

## Why a shell, not a bundled copy

Every client request resolves against `location.origin`: auth and push
fetch, `/pair/*`, and the `/client` WebSocket. Bundling the PWA into the
APK would point those at the app's own origin and freeze the UI at
install time. Loading the aggregator's page keeps the origin correct and
lets a web deploy reach installed phones with no APK update. The shell
only adds what a tab does not have: a launcher entry, a saved server
address, a file chooser for attachments, camera/mic permission, Back
handling, deep links, and a retry screen.

Push and passkeys are unchanged from the browser: push is Web Push via
the page's service worker, and passkeys are gated by the page's
`capabilities()` on `isSecureContext`. On the default plain-HTTP LAN
setup both are off, exactly as in Chrome; on an HTTPS `publicUrl` they
behave as they do in Chrome on Android. No Firebase/FCM or native
passkey code is added — the server's push endpoints are Web Push only.

## Use

1. Install the APK (below) and open it.
2. Enter the address printed by `omp-remote run`, or paste a pairing
   link from `omp-remote pair`. The address is remembered.
3. Pair on the terminal's prompt, as with the browser.

The overflow menu changes the server, reloads, or clears all site data
(sign-out, stored keys and preferences). Pairing links opened elsewhere
can be sent to the app with the deep link
`omp-remote://pair?url=<server>&code=<code>`.

## Build

Needs JDK 17 and the Android SDK (`platforms;android-35`,
`build-tools;35.0.0`).

```bash
cd apps/android
./gradlew assembleDebug   # installable debug APK
./gradlew testDebugUnitTest
```

The debug APK is at
`app/build/outputs/apk/debug/app-debug.apk` and is directly
installable (`adb install -r …`). Release builds are unsigned by
default; sign with your own keystore before distributing:

```bash
./gradlew assembleRelease -Pandroid.injected.signing.store.file=…
```

The CI workflow `.github/workflows/android.yml` builds and tests the
debug APK and uploads it as an artifact.

## Updates

The app checks GitHub Releases (`releases/latest`) automatically at
most once a day, and manually via the overflow menu's "Check for
updates…". When a newer release carries a signed `omp-remote.apk`
asset, the app downloads it and opens the system installer (with the
user's confirmation, and `REQUEST_INSTALL_PACKAGES` permission);
releases without an APK asset only offer the release page. A `v*` tag
triggers the workflow's `release` job, which builds a signed APK and
publishes it — that job needs the repository secrets
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`, and fails rather than
publishing an unsigned APK. Until a signed release exists, checks
report "no update" / "up to date" and nothing installs.

## Emulator

`setup-emulator.sh` installs the Android 35 `google_apis;x86_64`
system image, creates the `omp-remote` AVD, and boots it headlessly.
It needs KVM for usable speed; without `/dev/kvm` it forces TCG
software emulation (slow first boot). Then:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell monkey -p io.github.jvwageningen.ompremote -c android.intent.category.LAUNCHER 1
```

## Cleartext

The LAN default is plain HTTP, so `usesCleartextTraffic` is enabled, as
in a browser on that setup. Transcripts and commands are end-to-end
encrypted between phone and agent regardless. HTTPS origins are
verified normally; TLS errors are cancelled, never bypassed.
