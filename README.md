<img src="src-tauri/icons/128x128.png" alt="" width="80" />

# OpenShelf Audiobooks

**A free, open-source desktop player for public-domain audiobooks.** Search the catalog, listen chapter by chapter, or download a book to take it offline. No OpenShelf account or subscription is required.

[Download OpenShelf](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest) · [Keyboard shortcuts](#keyboard-shortcuts) · [Build from source](#build-from-source) · [Report a problem](https://github.com/yuki98238-star/openshelf-audiobooks/issues)

## Why I made OpenShelf

I’m visually impaired and physically disabled. I wanted a free, open-source way to listen to books on my computer. When I sit down to listen, I want to find my book, pick up where I left off, and control playback from the keyboard. That’s why I made OpenShelf.

I’m the software architect behind the app. All audiobooks and recordings come through [LibriVox](https://librivox.org/) and the [Internet Archive](https://archive.org/details/librivoxaudio). I don’t host the recordings or control which books, languages, readings, or editions are available. I’m grateful to the volunteers who record and catalog these books and to the Internet Archive for making them available.

LibriVox publishes [the texts it records and the recordings themselves in the public domain in the United States](https://librivox.org/pages/public-domain/). Copyright terms can differ elsewhere. If you live outside the US, check the status of a work in your country before downloading or sharing it.

## Get OpenShelf

Choose one package from the [latest release](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest). The release includes SHA-256 checksums for verifying your download.

| Platform | Package | Installation |
| --- | --- | --- |
| Fedora Linux, x86-64 | RPM | Open the RPM in Discover or use DNF. |
| Debian 13 or later, amd64 | DEB | Open the DEB in your package manager or use APT. |
| Linux with Flatpak, x86-64 | Flatpak | Install the single-file bundle. This version keeps its own library. |
| Linux, x86-64 | AppImage | Mark the file executable and run it directly. |
| Windows, x64 | EXE | Run the setup program. OpenShelf uses WebView2. |
| macOS 12 or later, Intel and Apple silicon | Universal DMG | Open the disk image and drag OpenShelf Audiobooks to Applications. |

The Windows installer and Linux packages are unsigned. The Mac build uses an [ad hoc signature](https://v2.tauri.app/distribute/sign/macos/) and is not notarized. Your system may show a warning or block installation. Only use files you trust.

From the directory containing your download, run the command for your Linux package.

```sh
# Fedora
sudo dnf install ./openshelf-audiobooks-0.2.0-1.x86_64.rpm

# Debian
sudo apt install ./openshelf-audiobooks_0.2.0_amd64.deb

# Flatpak
flatpak install --user ./OpenShelf-Audiobooks-0.2.0-x86_64.flatpak
flatpak run io.github.yuki98238_star.OpenShelf

# AppImage
chmod +x OpenShelf-Audiobooks-0.2.0-x86_64.AppImage
./OpenShelf-Audiobooks-0.2.0-x86_64.AppImage
```

## Listening

- Search by title, author, genre, or keyword. Different readings of the same work keep their edition names.
- Save books to **My books**, open a chapter list from the player, and resume at the saved position.
- Set playback speed and a sleep timer. Add bookmarks to find a passage again.
- Download chapters for travel. Switch to offline mode to play completed downloads without fetching a stream.
- Correct a title or author and choose your own cover. Edits stay on your computer and can be reset.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl + K or Cmd + K | Focus search |
| Space | Play or pause |
| Left arrow | Go back 15 seconds |
| Right arrow | Go forward 30 seconds |
| Alt + Left or Right | Navigate back or forward |

## Your library and privacy

OpenShelf keeps listening positions, saved books, preferences, bookmarks, downloads, and artwork on this device. Search terms and requests for books, covers, and audio go to the providers. There is no OpenShelf cloud service. Close the player before copying its data folder for a backup. **Settings** shows the location.

Native packages keep the original internal identifier `org.folio.audiobooks` so upgrades can open existing libraries. The Flatpak uses separate sandbox storage. The app displays LibriVox artwork when available, then looks for a cover on the exact Archive item. If neither has an image, a typeset cover displays the book’s title and author.

## Build from source

Install stable Rust 1.90 or newer, Node.js 22.12 or newer, and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). The project uses Rust, Tauri 2, HTML, CSS, and vanilla JavaScript. The Tauri CLI is installed with the project's npm dependencies.

```sh
npm ci
npm run tauri -- dev
```

To build a native release, run `npm run tauri -- build --ci -- --locked`. See the [package workflow](.github/workflows/release.yml), [provider contracts](docs/api-contracts.md), and [test notes](docs/native-validation.md).

## License and credits

OpenShelf’s code is available under the [MIT License](LICENSE). Third-party software, fonts, icons, and cover art retain their own terms. [Bundled notices](public/licenses/) include DM Sans, Lucide, and Tauri. The landscape and genre illustrations are original generated interface artwork. The software license does not change the public-domain status of LibriVox books and recordings.
