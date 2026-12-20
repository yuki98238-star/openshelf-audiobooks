#!/usr/bin/env bash
# Only use this with an AppImage built from this checkout. We execute its
# runtime to extract the filesystem and reuse that same runtime for repacking.
set -euo pipefail
source_image=$(realpath "${1:?Expected the path of the Tauri AppImage}")
dest=$(realpath -m "${2:-$source_image}")
cache=${XDG_CACHE_HOME:-$HOME/.cache}/tauri
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export ARCH=x86_64
cd "$work"
"$source_image" --appimage-extract >/dev/null
app=$work/squashfs-root
test -x "$app/usr/bin/openshelf-audiobooks"
test -f "$app/usr/lib/gstreamer-1.0/libgstmpg123.so"
test -f "$app/usr/lib/gstreamer-1.0/libgstwavparse.so"
test -x "$app/usr/lib/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"
# Mesa on a newer host can require Wayland symbols missing in the build
# distro's libraries. Load the system Wayland stack with its graphics driver.
find "$app/usr/lib" -name 'libwayland-*.so*' -delete
# Extraction can leave directories private to the build user. Normalize only
# the temporary payload, preserving which files are executable and never
# following symlinks to host libraries. Keep appimagetool's checks enabled.
chmod -R a+rX,go-w -- "$app"
test -x "$app/AppRun"
offset=$("$source_image" --appimage-offset)
[[ "$offset" =~ ^[0-9]+$ && "$offset" -gt 0 ]]
head -c "$offset" "$source_image" > runtime
mkdir tools
cd tools
"$cache/linuxdeploy-plugin-appimage.AppImage" --appimage-extract >/dev/null
tool=$PWD/squashfs-root/usr/bin/appimagetool
cd "$work"
"$tool" --runtime-file "$work/runtime" "$app" "$work/open.AppImage"
chmod 755 "$work/open.AppImage"
mv "$work/open.AppImage" "$dest"
