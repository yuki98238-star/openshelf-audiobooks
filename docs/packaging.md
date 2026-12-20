# Building desktop packages

Use a clean checkout, stable Rust, Node.js 22.12 or newer and [Tauri’s platform prerequisites](https://v2.tauri.app/start/prerequisites/). Run `npm ci` once at the repository root. The frontend builds automatically. Use the checked-in npm and Cargo lockfiles.

## Verify a download

Download the package and [SHA256SUMS](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/SHA256SUMS) into the same directory. Run the command for your operating system there. Compare the output with the entry for that exact filename. If it differs, discard the file. A checksum detects corruption. It does not authenticate the publisher.

| System | Command |
| --- | --- |
| Linux | `sha256sum --check --ignore-missing SHA256SUMS` |
| macOS | `shasum -a 256 OpenShelf-Audiobooks-0.3.1-macos-universal.dmg` |
| Windows PowerShell | `Get-FileHash .\OpenShelf-Audiobooks-0.3.1-windows-x64-setup.exe -Algorithm SHA256` |

## Fedora, Debian and AppImage

Install GTK 3 and WebKitGTK 4.1 development libraries, GStreamer base and good plugins including mpg123 and wavparse, PulseAudio support, patchelf, dpkg and RPM tools. On Fedora install the 64-bit variants. The [hosted Linux build](../.github/workflows/release.yml) lists the Ubuntu packages.

```sh
npm run tauri -- build --ci --bundles deb,rpm -- --locked
scripts/build-appimage.sh
```

The output goes under `src-tauri/target/release/bundle/`. Use the [AppImage build script](../scripts/build-appimage.sh) after the native build. It sets `NO_STRIP` so linuxdeploy’s older strip utility leaves modern ELF sections intact. It enables extraction during packaging so the build does not depend on FUSE mounts.

On Fedora the script locates the 64-bit plugins and the scanner in separate system directories, includes the WebKit GPU helper when present and filters out the i686 GIO module on multilib hosts. The temporary tools exist only for that invocation. The [final packaging step](../scripts/finish-appimage.sh) keeps the host Wayland libraries together with the host’s graphics driver. It restores read and traversal permissions on the extracted payload before repacking, so users other than the builder can run it. The initial and final images share the same AppImage runtime. Packaging checks for both the MP3 decoder and the WAV parser used by Voice Clarity.

Build the public AppImage on the oldest supported system. The [Tauri AppImage guidance](https://v2.tauri.app/distribute/appimage/) explains the glibc constraint. For this version the public build uses Ubuntu 24.04. A local build on Fedora 45 can require glibc 2.44 through WebKit and other bundled libraries. For RPM, express the minimum glibc ABI using `libc.so.6(GLIBC_2.39)(64bit)`. The Tauri RPM packager treats a version expression in the dependency list as a literal name.

## Flatpak

Use a Linux x86-64 host with Python 3, Flatpak, AppStream CLI, desktop-file-utils and the GNOME 50 runtime. With the Flathub remote configured, run the following.

```sh
flatpak install --user flathub org.gnome.Platform//50
scripts/build-flatpak.sh
```

This is a [single-file bundle](https://docs.flatpak.org/en/latest/single-file-bundles.html). The host compiles the binary. The script packages it against GNOME 50, validates the desktop entry and metainfo, exports the bundle, and imports it into a temporary repository for verification. It places the output in `releases/`. The runtime is installed separately. The app can use network, graphics, audio and its own storage. It does not request blanket home-directory access. The Flatpak identifier uses an underscore where the Tauri identifier needs a hyphen, so the sandbox grants the specific single-instance D-Bus name.

OpenShelf 0.3.1 also requests the MPRIS name `org.mpris.MediaPlayer2.OpenShelf` and access to the KDE tray watcher and desktop notifications. A working tray requires an AppIndicator library inside the runtime and a tray host. Otherwise the app falls back to ordinary minimization. Wayland shortcuts and external directories depend on portal support.

The Flatpak build changes the embedded identifier. Build the standard binary again before packaging another format.

## Windows and macOS

On a Windows x64 host with the MSVC toolchain, run the tests and create the NSIS installer. The [build script](../src-tauri/build.rs) embeds the Common Controls v6 dependency for the application and the library test executable. This avoids a [Windows startup failure in Tauri tests](https://github.com/tauri-apps/tauri/issues/11028) when native dialogs are linked.

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri -- build --ci --bundles nsis -- --locked
```

On a Mac with Xcode, create the universal disk image.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
APPLE_SIGNING_IDENTITY=- npm run tauri -- build --ci --target universal-apple-darwin --bundles dmg -- --locked
```

The Mac build uses [ad hoc signing](https://v2.tauri.app/distribute/sign/macos/). There is no Developer ID certificate, notarization or Windows Authenticode certificate in the repository.

## Publishing

Use the **Desktop packages** workflow on the main branch to build all native targets or retry a single target. Build the Flatpak separately. Check the workflow artifacts before staging the six installers in a draft release. **Linux installation checks** verifies the provided checksums and installs the draft RPM and DEB on clean Fedora and Debian images. **Desktop launch check** takes the run ID of a native Windows or Mac build from the main branch.

Run `cargo fetch --manifest-path src-tauri/Cargo.toml --locked` and `python3 scripts/release-notices.py` to collect dependency notices. The script uses the locked package sources and retrieves omitted license files from the corresponding workspace revisions. Use Python 3.11 or newer to run `python3 scripts/check-release.py --write` once all six installers and the notices archive are in `releases/`. Upload those files and `SHA256SUMS` to the draft release. With GitHub CLI authenticated, run `python3 scripts/check-release.py` to compare every uploaded digest with the local file before publishing. Never attach application data, listening history, credentials or the contents of the whole build directory.
