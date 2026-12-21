# ATMA Operator — dedicated Android variant

A standalone, downloadable Android app for one operator: Stephen.
It carries the full operational capacity of the ATMA platform —
live AI chat, Mythic operation, status, missions — plus the things
a phone can do that a web page cannot: a hardware-backed vault,
device-credential lock, and native networking that keeps every
secret out of the UI layer.

## The honest boundary, same as Termux

The phone is the **operator terminal**, not the server. Mythic
itself (Go server + Postgres + RabbitMQ + agents) and a 7B model
do not run on a Galaxy-class phone, and this app does not pretend
otherwise. It connects to the planes that do run them:

```
ATMA Operator (this APK, your phone only)
  |- AI chat --------> SnapDeploy gateway (or direct provider)
  |- Mythic operation -> Oracle VM gateway via Tailscale Serve
  '- Status/audit ----> gateway /gateway/status, local audit log
```

## Why the API key is NOT inside the APK

"Only I will have access" is true of the *deployment*, and the
design enforces it — but a downloadable APK can be unzipped by
anyone who obtains the file, and every string in it extracted.
Embedding a live API key in the APK would publish that key to
whoever gets the file. So the key lives in exactly two safe
places, your choice:

1. **Server-side (recommended):** in the SnapDeploy/Oracle gateway
   environment. The app holds only the gateway token.
2. **On-device:** entered once in the app's native vault dialog,
   encrypted with an Android Keystore key that never leaves the
   phone's secure hardware, for direct-provider mode.

Either way the APK itself contains no secret and is safe to
download from a public release. Access control is pairing:
without your gateway token (and Mythic login), the app is a
demo shell.

## Security design

- **Native vault.** Gateway token, provider key, and Mythic JWT
  are entered in native Android dialogs, stored AES-GCM
  encrypted under an Android Keystore key, and injected into
  requests by native code. The WebView UI never sees a secret
  value; it sends placeholders (`__GATEWAY_TOKEN__` etc.) that
  native code substitutes. Mythic auth responses are intercepted
  natively — the JWT is stored and stripped before the UI sees
  the response.
- **Device lock.** Cold start requires your device credential
  (PIN/pattern/biometric via the system prompt) when one is set.
- **No backup, no cleartext.** `allowBackup=false`, HTTPS only,
  `FLAG_SECURE` (no screenshots/recents thumbnails), no
  analytics, no third-party SDKs, no dependencies at all —
  framework Android only, which keeps the APK small and the
  supply chain empty.
- **Autonomy tiers unchanged.** Chat and read-only Mythic
  status are live; code edits are proposals; Mythic task
  creation is operator-typed and confirm-dialog gated. The app
  contains no scheduler that tasks Mythic on its own.
- **Wipe.** One tap in the Vault tab destroys every stored
  secret and the chat history.

## Capacity vs the web console

Everything the console does — status strip, streaming AI chat
(gateway / direct provider / labelled demo), DeepHat/Codeine
chat modes via the same gateway, Mythic login, callback/task/
payload-type/C2 listing, confirmed task creation, backend
status — plus: biometric/device lock, encrypted offline chat
history and proposal queue, native audit log with share/export,
Termux hand-off, and no browser localStorage anywhere near a
secret.

## Build and download

GitHub Actions builds the APK (Gradle does not run in the Muse
sandbox). Copy `android/github-workflows/atma-android-build.yml`
to `.github/workflows/` yourself — the GitHub App cannot write
workflow files — then dispatch it or push an `android/` change.
The run produces a downloadable `atma-operator-debug-apk`
artifact for direct sideload on your phone. For a signed release
APK, add your own signing keystore as repo secrets
(`SIGNING_KEYSTORE_BASE64`, `SIGNING_STORE_PASSWORD`,
`SIGNING_KEY_ALIAS`, `SIGNING_KEY_PASSWORD`); the build picks
them up automatically and never commits them. Your keystore,
your signature, your app.

First run on the phone: open Vault → Set up vault → enter the
SnapDeploy gateway URL + gateway token (and optionally a direct
provider base/model/key) → Status tab should go green → Chat.
For Mythic: join the tailnet, set the gateway URL to the
Tailscale Serve name, Mythic tab → Log in.

Build CI: `.github/workflows/atma-android-build.yml` on the
android-app branch builds the debug APK artifact
(`atma-operator-apk`) on pushes under `android/**`.
