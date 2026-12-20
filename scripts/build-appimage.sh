#!/usr/bin/env bash
# Run from a checkout with a freshly built Linux release executable.
set -euo pipefail
cd "$(dirname "$0")/.."
test -x src-tauri/target/release/openshelf-audiobooks

# linuxdeploy's embedded strip can reject modern .relr.dyn sections.
# AppImage tools work in build environments without FUSE via extraction.
export NO_STRIP=true APPIMAGE_EXTRACT_AND_RUN=1 ARCH=x86_64
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
config=()
if [[ -f /usr/lib64/gstreamer-1.0/libgstmpg123.so ]]; then
  plugins=/usr/lib64/gstreamer-1.0
  scanner=/usr/libexec/gstreamer-1.0/gst-plugin-scanner
  # The GTK plugin scans /usr/lib* indiscriminately on multilib Fedora.
  # Keep the i686 GIO module out of the x86_64 AppDir. Only intercept
  # this particular probe for the duration of the packaging process.
  cat > "$scratch/find" <<'EOF'
#!/usr/bin/env bash
if [[ $1 == /usr/lib && " $* " == *' -name libgiognutls.so '* ]]; then
  while [[ $1 != -name ]]; do shift; done
  exec /usr/bin/find /usr/lib64 "$@"
fi
exec /usr/bin/find "$@"
EOF
  chmod +x "$scratch/find"
  if command -v gdk-pixbuf-query-loaders-64 >/dev/null; then
    ln -s "$(command -v gdk-pixbuf-query-loaders-64)" "$scratch/gdk-pixbuf-query-loaders"
  fi
  export PATH="$scratch:$PATH"
  if [[ -x /usr/libexec/webkit2gtk-4.1/WebKitGPUProcess ]]; then
    config=(--config '{"bundle":{"linux":{"appimage":{"files":{"/usr/libexec/webkit2gtk-4.1/WebKitGPUProcess":"/usr/libexec/webkit2gtk-4.1/WebKitGPUProcess"}}}}}')
  fi
else
  plugins=/usr/lib/x86_64-linux-gnu/gstreamer-1.0
  scanner=/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner
fi
test -f "$scanner"
mkdir -p "$scratch/plugins" "$scratch/helpers"
# Only carry plugins needed to decode MP3 and Voice Clarity WAV, play, resample and seek audio.
# Avoid pulling unrelated video, device and GPU plugins from the build host.
for name in coreelements playback app typefindfunctions gio soup id3demux mpg123 \
    audioparsers audioconvert audioresample audiomixer audiorate audiofx volume \
    autodetect pulseaudio rawparse wavparse equalizer; do
  cp "$plugins/libgst$name.so" "$scratch/plugins/"
done
if [[ -f "$plugins/libgstalsa.so" ]]; then cp "$plugins/libgstalsa.so" "$scratch/plugins/"; fi
cp "$scanner" "$scratch/helpers/"
export GSTREAMER_PLUGINS_DIR="$scratch/plugins" GSTREAMER_HELPERS_DIR="$scratch/helpers"
npm run tauri -- bundle --ci --bundles appimage "${config[@]}" "$@"

scripts/finish-appimage.sh src-tauri/target/release/bundle/appimage/*.AppImage
