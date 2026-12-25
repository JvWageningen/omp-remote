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

## Cleartext

The LAN default is plain HTTP, so `usesCleartextTraffic` is enabled, as
in a browser on that setup. Transcripts and commands are end-to-end
encrypted between phone and agent regardless. HTTPS origins are
verified normally; TLS errors are cancelled, never bypassed.
