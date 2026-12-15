<img src="src-tauri/icons/128x128.png" alt="" width="80" />

# OpenShelf Audiobooks

**A free, open-source desktop player for public-domain audiobooks.** Search the catalog, listen chapter by chapter, or download a book to take it offline. No OpenShelf account or subscription is required.

[Download OpenShelf](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest) · [Screenshots](#screenshots) · [Keyboard shortcuts](#keyboard-shortcuts) · [Build from source](#build-from-source) · [Report a problem](https://github.com/yuki98238-star/openshelf-audiobooks/issues)

![OpenShelf home with a Resume button for the current chapter, a shelf of LibriVox recordings, genre browsing and playback controls.](docs/images/home.png)

## Why I made OpenShelf

I’m visually impaired and physically disabled. I wanted a free, open-source way to listen to books on my computer. When I sit down to listen, I want to find my book, pick up where I left off, and control playback from the keyboard. That’s why I made OpenShelf.

### How I built it

**I used AI to write code for OpenShelf.** I’m the software architect, and I stayed involved at every stage, from deciding how the app should work and designing its architecture to guiding implementation, testing, and release. There was a human in the loop throughout development.

### Where the books come from

All audiobooks and recordings come through [LibriVox](https://librivox.org/) and the [Internet Archive](https://archive.org/details/librivoxaudio). I don’t host the recordings or control which books, languages, readings, or editions are available. I’m grateful to the volunteers who record and catalog these books and to the Internet Archive for making them available.

All the books and recordings in the LibriVox catalog are in the **public domain in the United States**. Copyright terms can differ elsewhere. See [LibriVox’s public-domain statement](https://librivox.org/pages/public-domain/) and check the status of a work in your country before downloading or sharing it.

## Get OpenShelf

> [!IMPORTANT]
> I was only able to test OpenShelf live on **Fedora Linux**. I don’t have access to a Windows PC or a Mac.
>
> **Audio playback is untested and unverified on Windows and macOS.** [Automated checks](docs/native-validation.md) confirmed that OpenShelf launches on Windows and an Intel Mac. Those checks did not test streaming or offline playback.

Choose one package from the [latest release](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest). The release includes SHA-256 checksums for verifying your download.

| Platform | Package | Installation |
| --- | --- | --- |
| Fedora Linux, x86-64 | [RPM](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/openshelf-audiobooks-0.2.0-1.x86_64.rpm) | Open the RPM in Discover or use DNF. |
| Debian 13 or later, amd64 | [DEB](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/openshelf-audiobooks_0.2.0_amd64.deb) | Open the DEB in your package manager or use APT. |
| Linux with Flatpak, x86-64 | [Flatpak](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/OpenShelf-Audiobooks-0.2.0-x86_64.flatpak) | Install the single-file bundle. It uses GNOME 50 and keeps its own library. |
| Linux with glibc 2.39 or newer, x86-64 | [AppImage](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/OpenShelf-Audiobooks-0.2.0-x86_64.AppImage) | Mark the file executable and run it directly. Requires X11 or XWayland. |
| Windows, x64 | [EXE](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/OpenShelf-Audiobooks-0.2.0-windows-x64-setup.exe) | Run the setup program. OpenShelf uses WebView2. |
| macOS 12 or later, Intel and Apple silicon | [Universal DMG](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/OpenShelf-Audiobooks-0.2.0-macos-universal.dmg) | Open the disk image and drag OpenShelf Audiobooks to Applications. |

The Windows installer and Linux packages are unsigned. The Mac build uses an [ad hoc signature](https://v2.tauri.app/distribute/sign/macos/) and is not notarized. Your system may show a warning or block installation. Only use files you trust. [Verify your download](docs/packaging.md#verify-a-download) against the release checksums.

### Linux installation

From the directory containing your download, run **only the commands for your package**. Close older copies of OpenShelf first.

**Fedora**

```sh
sudo dnf install ./openshelf-audiobooks-0.2.0-1.x86_64.rpm
```

**Debian**

```sh
sudo apt install ./openshelf-audiobooks_0.2.0_amd64.deb
```

**Flatpak**

```sh
flatpak install --user ./OpenShelf-Audiobooks-0.2.0-x86_64.flatpak
flatpak run io.github.yuki98238_star.OpenShelf
```

**AppImage**

```sh
chmod +x OpenShelf-Audiobooks-0.2.0-x86_64.AppImage
./OpenShelf-Audiobooks-0.2.0-x86_64.AppImage
```

If FUSE cannot mount the AppImage, run it in extraction mode.

```sh
./OpenShelf-Audiobooks-0.2.0-x86_64.AppImage --appimage-extract-and-run
```

## Screenshots

These screenshots were captured in the Linux desktop app. Select an image to see it at full size.

### Browse by genre

Open **Discover** to explore a genre. The player stays visible while you browse, so you can pause or skip back without leaving the page.

![Discover shows nine illustrated genres, including Mystery, Science fiction and Poetry, with playback controls along the bottom.](docs/images/discover.png)

### Find a reading

Search by keyword or narrow the results by title, author and genre. A search for Jane Austen shows several readings of the same novel with different covers and running times.

![Search results for Jane Austen show four versions of Pride and Prejudice, alongside other novels and their running times.](docs/images/search.png)

### Choose a book

Open a cover to see the narrators, language, running time and chapter list. **Play** starts the recording, **Save to library** adds it to My books, and **Download** saves all its chapters for offline listening.

![The Pride and Prejudice details page shows the readers, a 13 hour 6 minute duration, 37 chapters, and Play, Save to library and Download controls.](docs/images/book-details.png)

### Listen by chapter

Select the current book in the bottom bar to open **Now playing**. Choose a chapter or resume at the saved position. Use the player to change the speed, set a sleep timer and bookmark a passage.

![Now playing with the cover on the left and seven chapters on the right. The current chapter is highlighted and playback controls stay visible.](docs/images/chapters.png)

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl + K or Cmd + K | Focus search |
| Space | Play or pause |
| Left arrow | Go back 15 seconds |
| Right arrow | Go forward 30 seconds |
| Alt + Left or Right | Navigate back or forward |

## Your library and privacy

OpenShelf keeps listening positions, saved books, preferences, bookmarks, downloads, and artwork on this device. Search terms and requests for books, covers, and audio go to the providers. There is no OpenShelf cloud service. Close the player before copying its data folder for a backup. **Settings** shows the location.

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

OpenShelf’s code is available under the [MIT License](LICENSE). Third-party software, fonts, icons, and cover art retain their own terms. [Bundled notices](public/licenses/) include DM Sans, Lucide, and Tauri. The [dependency notices archive](https://github.com/yuki98238-star/openshelf-audiobooks/releases/download/v0.2.0/OpenShelf-Audiobooks-0.2.0-notices.zip) includes Rust licenses and source links. The landscape and genre illustrations are original generated interface artwork. The software license does not change the public-domain status of LibriVox books and recordings.
