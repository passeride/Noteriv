# Native Git synchronization

Desktop and Android/iOS now use `crates/noteriv-git` (git2-rs/libgit2).
Desktop's existing IPC methods are adapters; mobile uses the local Expo module
in `phone/modules/noteriv-git`. Git does not need to be installed separately.
The old phone per-file REST synchronization implementation has been removed.

## Configure a vault

1. Open Settings > Sync. Save an HTTPS or SSH remote URL. Any Git server speaking
   these protocols is supported; provider-specific API detection is unnecessary.
2. Set your Git author name and email on each device. Existing desktop Git author
   configuration continues to work.
3. For HTTPS, save a username and access token. For SSH, save a PEM private key
   and optional passphrase. Desktop can use an SSH agent by leaving the key blank.
   Enter the server's SHA256 host fingerprint after checking it independently.
   The application never accepts unknown SSH host keys automatically.
4. Run sync. The status panel shows the last successful sync, current work,
   changed file paths, ahead/behind counts, errors and unresolved conflicts.

Credentials are bound to the remote's scheme, host and port. Changing servers
requires saving credentials again. GitHub App tokens are used only on
`https://github.com`. TLS certificates remain verified; HTTPS redirects are
not followed with Git credentials. Android loads its TrustManager CA roots directly into the native Git TLS certificate store. Apple uses SecureTransport;
Windows uses WinHTTP.

Local edits are committed before fetching. Fast-forwards use safe checkout.
Diverged histories merge normally. A conflict pauses synchronization and prevents
push. The current working file is preserved under `.noteriv/conflict-recovery/`
before a resolution replaces it, so edits made after the merge started are recoverable.
Resolve each file by keeping local or remote in Settings. Both original
versions remain in Git history, including binary files. The last resolution makes
a two-parent merge commit; push is a separate, explicit sync afterward. Existing
rebases and detached HEAD states require attention rather than automatic abort.
Synchronization never deletes the vault to obtain a fresh copy.

The engine has a per-repository process lock. Mobile saves the live editor before
sync and protects edits made while sync was running; it no longer syncs every five
seconds. Automatic mobile sync respects `autoSync` and the configured interval
(minimum one minute). Git sync covers tracked files/attachments, not only markdown.
`.noteriv/` and `.trash/` are locally excluded from new repositories.

## Credentials and migration

Desktop uses Windows Credential Manager, macOS Keychain, or Linux Secret Service
with the keyring crate. Portable desktop builds also use the OS store, not a file
beside the executable. Linux may ask to unlock the user's credential store.

Mobile uses Expo SecureStore (Android Keystore-backed encryption / iOS Keychain).
Existing desktop Base64 token envelopes and mobile AsyncStorage tokens are migrated
on demand. The secure write is read back before the old entry is removed. Errors
are surfaced; there is no plaintext or Base64 fallback. Disconnect, vault deletion
and mobile app reset remove the secure entries too. Tokens and private keys are
never written inside a vault or embedded in Git remote URLs.

## GitHub App sign-in

Create a GitHub App under your own account/organization. Grant repository Contents
read/write and install it only on the repositories you want to synchronize.
Enter its **client ID**, not the app ID, in Settings > Sync. No client secret or
GitHub App private key belongs in desktop/mobile builds.

### Device Flow (no backend)

Enable Device Flow in the GitHub App settings. Leave the broker URL blank.
Noteriv displays GitHub's user code and opens `https://github.com/login/device`.
Polling respects `authorization_pending`, `slow_down`, cancellation and expiry.
Access/refresh tokens and expiration metadata are saved in the secure store.
Expired access tokens refresh directly with GitHub, without a client secret,
which GitHub permits for tokens issued by Device Flow.

### Browser OAuth with an optional broker

`services/github-auth/server.mjs` is a minimal Node 22+ service. Configure the
GitHub App callback URL as `https://YOUR_AUTH_HOST/callback` and run:

```sh
GITHUB_CLIENT_ID=Iv1.example \
GITHUB_CLIENT_SECRET=your-server-side-secret \
PUBLIC_URL=https://YOUR_AUTH_HOST \
PORT=8787 node services/github-auth/server.mjs
```

Put an HTTPS reverse proxy in front of localhost:8787. Set its request timeout and
body size limits, and disable/redact callback query strings in access logs. Enter
that HTTPS origin as the broker URL in Noteriv. The broker is trusted with tokens
during exchange and refresh; host your own if that trust boundary matters.

Each authorization uses a random state, S256 PKCE verifier and a separate random
claim secret. The callback stores the authorization code in a short-lived in-memory
session. The native client claims it with its verifier and claim secret; no token
is placed in a URL, custom scheme or browser storage. Claims expire after ten
minutes and are single-use. The service limits request sizes, sessions and request
rates; it stores no tokens on disk. Restarting it cancels pending logins. Run a
single instance or provide a shared transactional session store before scaling it.
The broker refresh endpoint exchanges only refresh-token grants.

Official protocol references:

- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens

## Build

Desktop: `cd desktop && npm ci && npm run build`. Linux builds need the existing
Tauri GTK/WebKit dependencies plus `libdbus-1-dev` for Secret Service. Lockfiles are
included for both Rust manifests.

Android: install Rust, the Android SDK/NDK, `cargo-ndk`, and the targets
`aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`. Then:

```sh
cd phone
npm ci
npm run build:git:android
npx expo prebuild --platform android
npx expo run:android
```

On macOS, install the Rust targets `aarch64-apple-ios`, `aarch64-apple-ios-sim`,
`x86_64-apple-ios`, Xcode and CocoaPods. Run `npm run build:git:ios` before
`npx expo prebuild --platform ios` / `npx expo run:ios`. The script produces the
XCFramework used by the local module. Native build outputs are ignored by Git.
Expo Go can still open local notes, but cannot execute the native Git module.

**Build & Release** (`.github/workflows/release.yml`) runs the Rust and OAuth
tests alongside desktop installer builds and the unsigned iOS simulator build.
Branch and pull request runs upload an installable ARM64 Android test APK with
the JavaScript bundle and native libraries. Tagged releases use the EAS APK job
when Expo credentials are configured.

## First sync on mobile and large vaults

For a new local Git branch with no local commits or files to commit, the first
GitHub sync over HTTPS downloads the current revision of the selected branch.
Open and edit the files while the vault still shows that history is pending.
**Download history** (or the next sync) fetches the rest of that branch before
uploading local commits. If history download is interrupted, the files already
checked out are still usable. An existing vault with local commits goes through
the regular merge path. Older revisions and file recovery can only use history
that has already downloaded.

The app reports Git objects and transfer bytes during download, and file counts
while applying the checkout. Manual sync keeps the display awake while Noteriv
is in the foreground. Switching apps or manually locking the phone is subject to
the operating system's app suspension rules. A later sync can continue from the
last completed phase. Git can retry a dropped fetch, but a partially downloaded
pack is not an independently resumable file.

Large attachments still present in the current revision are part of the first
Git fetch. [Git LFS](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-git-large-file-storage)
puts binary content behind pointers. Noteriv's native Git adapter does not yet
hydrate those pointers or upload LFS objects. Supporting LFS would need verified
per-object downloads and uploads using the server's LFS API, a local cache, and
explicit handling of attachments that are unavailable offline. Existing Git
history needs a separate migration if its older binary versions are also to move
to LFS.

## Reuse and attribution

This implementation retains upstream Noteriv's IPC/API shape. The mobile secure
migration follows the approach in covuaduongsinh/Noteriv's `phone/lib/storage.ts`,
with the insecure AsyncStorage fallback removed. That fork's commits informed the
commit-before-merge approach and regression cases, rather than merging its much
larger web/product refactor:

- `405d2b32f5e369ab759ac912b071fb6b2fdc9579`: commit before merge on desktop.
- `f6fff45192b93064b580c84824f9c5d45437893c`: preserve concurrent edits/conflicts.
- `b1921a9ecd0bb77e552bea3083912a77100a0349`: deletion/rename and sync simulations.

The source fork and upstream are MIT licensed. The shared Rust engine and native
bridges here are new code.

## File history and deleted-file recovery

On desktop, right-click a file in the file navigator to open **Git file history**. On mobile, open a note and choose **Git file history** in its menu or command palette; select a commit to read that version. Historical paths are followed across detected renames. Binary files have commit history but no text preview.

**Recover deleted files (Git)** is available from the desktop navigator and Trash, and on mobile from Trash or the file-panel actions / command palette. The list scans the current local branch's first-parent history (up to 5,000 commits and 1,000 results), including tracked files missing from the working tree. It uses the parent of the deletion commit, not the deletion commit itself. It ignores detected renames, existing files, hidden metadata, symlinks and blobs over 64 MiB. Recovery writes exact bytes at the original path, refuses overwrite and pending merges, and leaves the index and HEAD unchanged. Sync or commit explicitly afterwards. Files never committed to Git cannot be recovered here; other branches and remote-only history are not scanned.
