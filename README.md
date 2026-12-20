<img src="src-tauri/icons/128x128.png" alt="" width="80" />

# OpenShelf Audiobooks

**A free, open-source desktop player for public-domain audiobooks.** Search the catalog, listen chapter by chapter, or download a book to take it offline. No OpenShelf account or subscription is required.

[Download OpenShelf](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest) · [Screenshots](#screenshots) · [Keyboard shortcuts](#keyboard-shortcuts) · [Build from source](#build-from-source) · [Report a problem](https://github.com/yuki98238-star/openshelf-audiobooks/issues)

![OpenShelf home with a Resume button for the current chapter, a shelf of LibriVox recordings, genre browsing and playback controls.](docs/images/desktop-home.png)

## Why I made OpenShelf

I’m visually impaired and physically disabled. I wanted a free, open-source way to listen to books on my computer. When I sit down to listen, I want to find my book, pick up where I left off, and control playback from the keyboard. That’s why I made OpenShelf.

### How I built it

**I used AI to write code for OpenShelf.** I’m the software architect, and I stayed involved at every stage, from deciding how the app should work and designing its architecture to guiding implementation, testing, and release. There was a human in the loop throughout development.

### Where the books come from

All audiobooks and recordings come through [LibriVox](https://librivox.org/) and the [Internet Archive](https://archive.org/details/librivoxaudio). I don’t host the recordings or control which books, languages, readings, or editions are available. I’m grateful to the volunteers who record and catalog these books and to the Internet Archive for making them available.

All the books and recordings in the LibriVox catalog are in the **public domain in the United States**. Copyright terms can differ elsewhere. See [LibriVox’s public-domain statement](https://librivox.org/pages/public-domain/) and check the status of a work in your country before downloading or sharing it.

## What’s new in 0.3.1

**Voice Clarity on Linux.** This update fixes an issue where the playback timer kept moving while the speakers stayed silent. The fix works with downloaded and streamed chapters. [See the audio settings](#voice-clarity-on-linux).

**Background and text colors.** In **Settings → Theme customization**, you can now set the main background, sidebar, panels and dialogs, player bar, primary text and secondary text independently. Each theme remembers its own colors. You can preview a change, reset a single color, or undo a full reset.

[![OpenShelf’s theme settings with a plum background, cream headings, lavender secondary text and a separate color for the player bar.](docs/images/custom-colors.png)](docs/images/custom-colors.png)

[Read the release notes](docs/release-0.3.1.md) · [Upgrading and restoring a library](docs/desktop-upgrade.md)

## What you can do

- **Find a reading.** Search by title, author, genre, keyword, language or narrator. Choose [**Compare editions**](docs/images/desktop-editions.png) to see available solo, collaborative and dramatic readings. Reader credits vary by recording.
- **Organize your books.** Create shelves, filter by listening status, add titles to Up Next and search your notes. Press **B** to save a passage. Edit the note and tags under **Bookmarks & Notes**, or export them to Markdown or JSON.
- **Listen your way.** Set a different speed for a particular book, adjust each skip interval, or pause automatically at the end of the chapter. Voice clarity, loudness leveling and silence shortening are optional. With **Shorten silence** enabled, long quiet passages play at 3×. The audio files stay unchanged.
- **Take a few chapters with you.** Choose **Select chapters** on the book page. Use **Downloads** to pause or resume a transfer. **Settings → Storage & cache** shows disk usage, lets you remove audio while keeping your notes and lets you choose a directory for new downloads.
- **Personalize your desktop.** Collapse the sidebar, switch between Obsidian Dark, Crisp Light and Warm Sepia, or customize shortcuts. Desktop notifications, global shortcuts and minimizing to the tray are opt-in and depend on desktop support.

## Get OpenShelf

> [!IMPORTANT]
> I was only able to test OpenShelf live on **Fedora Linux**. I don’t have access to a Windows PC or a Mac.
>
> **Audio playback is untested and unverified on Windows and macOS.** The [validation report](docs/native-validation.md) lists automated checks separately from live listening tests.

Choose one package from the [latest release](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest). You can check your download against the [SHA-256 checksums](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/SHA256SUMS).

**Updating from 0.3.0?** Close OpenShelf and install the same package type to keep using your library, progress, downloads and preferences. Flatpak has its own library. See the [upgrade and backup guide](docs/desktop-upgrade.md) if you’re changing package types.

| Platform | Package | Installation |
| --- | --- | --- |
| Fedora Linux, x86-64 | [RPM](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/openshelf-audiobooks-0.3.1-1.x86_64.rpm) | Open the RPM in Discover or use DNF. |
| Debian 13 or later, amd64 | [DEB](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/openshelf-audiobooks_0.3.1_amd64.deb) | Open the DEB in your package manager or use APT. |
| Linux with Flatpak, x86-64 | [Flatpak](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/OpenShelf-Audiobooks-0.3.1-x86_64.flatpak) | Install the single-file bundle. It uses GNOME 50 and keeps its own library. |
| Linux with glibc 2.39 or newer, x86-64 | [AppImage](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/OpenShelf-Audiobooks-0.3.1-x86_64.AppImage) | Mark the file executable and run it directly. Requires X11 or XWayland. |
| Windows, x64 | [EXE](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/OpenShelf-Audiobooks-0.3.1-windows-x64-setup.exe) | Run the setup program. OpenShelf uses WebView2. |
| macOS 12 or later, Intel and Apple silicon | [Universal DMG](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/OpenShelf-Audiobooks-0.3.1-macos-universal.dmg) | Open the disk image and drag OpenShelf Audiobooks to Applications. |

The Windows installer and Linux packages are unsigned. The Mac build uses an [ad hoc signature](https://v2.tauri.app/distribute/sign/macos/) and is not notarized. Your system may show a warning or block installation. Only use files you trust. [Verify your download](docs/packaging.md#verify-a-download) against the release checksums.

### Linux installation

From the directory containing your download, run **only the commands for your package**. Close older copies of OpenShelf first.

**Fedora**

```sh
sudo dnf install ./openshelf-audiobooks-0.3.1-1.x86_64.rpm
```

**Debian**

```sh
sudo apt install ./openshelf-audiobooks_0.3.1_amd64.deb
```

**Flatpak**

```sh
flatpak install --user ./OpenShelf-Audiobooks-0.3.1-x86_64.flatpak
flatpak run io.github.yuki98238_star.OpenShelf
```

**AppImage**

```sh
chmod +x OpenShelf-Audiobooks-0.3.1-x86_64.AppImage
./OpenShelf-Audiobooks-0.3.1-x86_64.AppImage
```

If FUSE cannot mount the AppImage, run it in extraction mode.

```sh
./OpenShelf-Audiobooks-0.3.1-x86_64.AppImage --appimage-extract-and-run
```

## Screenshots

Captured in the native Linux app using an isolated library. Select an image for a closer look.

### Choose a theme

These views show the same paused chapter of *The Art of War*. Use **Change theme** in the title bar to switch while listening. Choose **Customize theme** to open the full settings.

| Obsidian Dark | Crisp Light | Warm Sepia |
| --- | --- | --- |
| [![Dark navy chapter list with a blue selection](docs/images/theme-obsidian.png)](docs/images/theme-obsidian.png) | [![Pale chapter list with dark text and blue controls](docs/images/theme-light.png)](docs/images/theme-light.png) | [![Cream chapter list with brown text and copper controls](docs/images/theme-sepia.png)](docs/images/theme-sepia.png) |

### Customize background and text colors

Open **Settings → Theme customization**, choose a base theme and click the color square beside any setting. You can also type a six-digit hex color such as `#9964F7`. Press **Enter** to save or **Escape** to cancel the preview.

| Obsidian Dark with an iris accent | Crisp Light with a navy sidebar and player |
| --- | --- |
| [![Obsidian Dark settings with a purple accent, large text, serif headings and reduced motion.](docs/images/desktop-theme.png)](docs/images/desktop-theme.png) | [![Crisp Light settings with dark blue navigation and playback controls alongside a white settings panel.](docs/images/custom-mixed.png)](docs/images/custom-mixed.png) |

- **Readability.** OpenShelf adjusts text shades for each background. **Higher contrast** can also lighten or darken a background. Your original color choices stay saved. You can enlarge text, switch headings to a sans serif font, hide background scenery and reduce motion.
- **Reset one color.** Use the curved arrow beside it. **Theme default** clears only the accent for the current theme.
- **Reset everything in Appearance.** Choose **Reset appearance**, then **Undo reset** to bring back your previous settings before making another change. Your listening preferences stay the same.

### Voice Clarity on Linux

Under **Settings → Voice & sound**, enable **Voice clarity** to reduce low rumble and bring out speech. Leave **Loudness leveling** and **Shorten silence** off to use the new Linux playback path. Turning on either of those effects still uses Web Audio.

[![Voice and sound settings with Voice clarity enabled, Loudness leveling off and Shorten silence off.](docs/images/voice-clarity.png)](docs/images/voice-clarity.png)

With Voice Clarity alone, OpenShelf loads the compressed chapter into memory before playing it. Streaming can take tens of seconds to start, depending on the chapter size and your connection. Download a chapter first to avoid that wait. If it exceeds 48 MiB or the filter can’t process it, OpenShelf shows a notice and plays the original MP3. Your downloads stay unchanged.

### Compare recordings

Open a book and choose **Compare editions**. Select a recording to see its narrators, runtime, cover and chapters. Each recording keeps its own progress.

![Six recordings of Pride and Prejudice, including solo narrations, collaborative readings and a dramatic reading.](docs/images/desktop-editions.png)

### Listen by chapter

Select the current book in the bottom bar to open **Now Playing**. Jump to a passage on the whole-book timeline or pick a chapter. Use the player to change the speed, set a sleep timer or save a bookmark.

![Now Playing with the whole-book timeline, chapter durations, narrator credits, offline indicators and Up Next queue.](docs/images/desktop-playing.png)

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl + K or Cmd + K | Focus search |
| Space | Play or pause |
| Left arrow | Go back 15 seconds |
| Right arrow | Go forward 30 seconds |
| Shift + Left or Right | Previous or next chapter |
| Up or Down | Adjust volume |
| B | Bookmark this passage |
| Alt + Left or Right | Navigate back or forward |

Change the shortcuts and skip intervals in **Settings**. Global shortcuts add **Ctrl + Alt** to the chosen keys. On Wayland, the desktop portal asks you to approve the bindings.

## Your library and privacy

OpenShelf keeps listening positions, saved books, preferences, bookmarks, downloads, and artwork on this device. Search terms and requests for books, covers, and audio go to the providers. There is no OpenShelf cloud service. Close the player before copying its data folder for a backup. **Settings** shows the location.

OpenShelf has no telemetry. **Offline mode** stops external requests and pauses transfers. The system media player can display your current title, chapter, author and cached artwork, including on your lock screen. Optional download notifications include the book title.

Use **Settings → Local backup** to export your books, shelves, queue, bookmarks, notes, listening progress and preferences to a local JSON file. It contains private reading data in plain text. Audio, cover images and device paths stay on the original computer. Import replaces the library, keeps existing downloads and saves a recovery copy first. See [data and recovery](docs/desktop-upgrade.md) before switching between versions.

You may see `org.folio.audiobooks` in the name of the data folder. It’s an internal identifier from an earlier name for OpenShelf. Keeping it lets native upgrades find your existing library, downloads and bookmarks. OpenShelf Audiobooks is independent of other apps named Folio. The Flatpak uses separate sandbox storage.

OpenShelf displays LibriVox artwork when available, then looks for a cover on the exact Archive item. If neither has an image, a typeset cover displays the book’s title and author. You can correct a title or author and choose your own cover. Edits stay on your computer and can be reset.

## Build from source

Install stable Rust 1.90 or newer, Node.js 22.12 or newer, and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). The project uses Rust, Tauri 2, HTML, CSS, and vanilla JavaScript. The Tauri CLI is installed with the project's npm dependencies.

```sh
npm ci
npm run tauri -- dev
```

See the [package build guide](docs/packaging.md) for the Fedora AppImage workaround, Flatpak export and native Windows and Mac commands. The [provider contracts](docs/api-contracts.md) describe metadata matching and network limits. The [test notes](docs/native-validation.md) explain which platforms and features were exercised.

Accessibility feedback and contributions are welcome. See [how to contribute](CONTRIBUTING.md) or [report a security issue privately](SECURITY.md).

## License and credits

OpenShelf’s code is available under the [MIT License](LICENSE). Third-party software, fonts, icons, and cover art retain their own terms. [Bundled notices](public/licenses/) include DM Sans, Source Serif 4, Lucide, and Tauri. The [dependency notices archive](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.3.1/OpenShelf-Audiobooks-0.3.1-notices.zip) includes Rust licenses and source links. The landscape and genre illustrations are original generated interface artwork. The software license does not change the public-domain status of LibriVox books and recordings.
