## Voice Clarity and custom colors

**Linux playback.** Fixed a problem where the timer could advance while the speakers stayed silent with Voice Clarity enabled. To use the new audio path, turn on **Settings → Voice & sound → Voice clarity** and leave **Loudness leveling** and **Shorten silence** off. It works with streams and downloads.

**Starting a chapter.** With Voice Clarity alone, OpenShelf loads the compressed chapter into memory before playback. A stream can take tens of seconds to start. Download the chapter first to avoid that wait. If the chapter exceeds 48 MiB or the filter cannot read it, OpenShelf shows a notice and plays the original recording. Your audio files stay unchanged.

**Theme customization.** Set the main background, panels and dialogs, sidebar, player bar, primary text and secondary text separately for each theme. Use the color picker or type a six-digit hex color. Press **Enter** to save or **Escape** to cancel a preview. OpenShelf adjusts shades for contrast while keeping your chosen colors in your preferences. The arrow beside each color resets that color alone.

[See screenshots](https://github.com/yuki98238-star/openshelf-audiobooks#screenshots) · [Verify a download](https://github.com/yuki98238-star/openshelf-audiobooks/blob/main/docs/packaging.md#verify-a-download) · [Library and backup guide](https://github.com/yuki98238-star/openshelf-audiobooks/blob/main/docs/desktop-upgrade.md)

### Updating

Close OpenShelf and install the same package type you currently use. Version 0.3.1 keeps your existing library, listening progress, bookmarks, downloads and preferences. Flatpak has its own library. For an extra backup, export your library from Settings and copy downloaded recordings separately.

### Testing and distribution

I could only test live on Fedora Linux. I do not have a Windows PC or a Mac. **Audio playback on Windows and macOS remains untested and unverified.** Linux and Windows packages are unsigned. The universal Mac app uses ad hoc signing and has not been notarized.
