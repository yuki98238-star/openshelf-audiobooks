#!/usr/bin/env bash
# Package a host build against the GNOME runtime, without installing an SDK
# or granting the app access to the host home directory.
set -euo pipefail
cd "$(dirname "$0")/.."
id=io.github.yuki98238_star.OpenShelf
runtime=50
version=$(node -p "require('./package.json').version")
config=packaging/linux/flatpak.conf.json
bundle="releases/OpenShelf-Audiobooks-$version-x86_64.flatpak"
test "$(uname -m)" = x86_64
flatpak info "org.gnome.Platform//$runtime" >/dev/null
mkdir -p releases
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
build=$work/build
files=$build/files

npm run tauri -- build --ci --no-bundle --config "$config" -- --locked "$@"
flatpak build-init --arch=x86_64 "$build" "$id" org.gnome.Platform org.gnome.Platform "$runtime"
install -Dm755 src-tauri/target/release/openshelf-audiobooks "$files/bin/openshelf-audiobooks"
install -Dm644 LICENSE "$files/share/licenses/$id/LICENSE"
install -Dm644 packaging/linux/"$id".metainfo.xml "$files/share/metainfo/$id.metainfo.xml"
for size in 32 64 128 256; do
  icon="src-tauri/icons/${size}x${size}.png"
  if [[ $size == 256 ]]; then icon=src-tauri/icons/128x128@2x.png; fi
  install -Dm644 "$icon" "$files/share/icons/hicolor/${size}x${size}/apps/$id.png"
done
desktop="$files/share/applications/$id.desktop"
mkdir -p "$(dirname "$desktop")"
sed -e 's/{{name}}/OpenShelf Audiobooks/' -e 's/{{exec}}/openshelf-audiobooks/' \
  -e "s/{{icon}}/$id/" -e 's/{{comment}}/Listen to public-domain audiobooks/' \
  -e 's/{{categories}}/AudioVideo;Audio;Music;/' src-tauri/openshelf.desktop.hbs > "$desktop"
desktop-file-validate "$desktop"
appstreamcli validate --no-net "$files/share/metainfo/$id.metainfo.xml"
# build-export reads a catalog and cached icons, in addition to the metainfo.
python3 - "$files/share" "$id" <<'PY'
import gzip
import shutil
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

share, app = Path(sys.argv[1]), sys.argv[2]
catalog = ET.Element("components", version="1.0")
component = ET.parse(share / "metainfo" / f"{app}.metainfo.xml").getroot()
component.remove(component.find("metadata_license"))
catalog.append(component)
for size in ("64", "128"):
    path = f"{size}x{size}"
    name = f"{app}.png"
    target = share / "app-info" / "icons" / "flatpak" / path / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(share / "icons" / "hicolor" / path / "apps" / name, target)
    ET.SubElement(component, "icon", type="cached", width=size, height=size).text = name
dest = share / "app-info" / "xmls" / f"{app}.xml.gz"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_bytes(gzip.compress(ET.tostring(catalog, encoding="utf-8", xml_declaration=True), mtime=0))
PY
# Tauri identifiers permit a hyphen here. Flatpak requires an underscore.
# Allow just the single-instance name corresponding to our Tauri identifier.
identifier=$(node -p "require('./$config').identifier")
flatpak build-finish --command=openshelf-audiobooks --sdk=org.gnome.Sdk/x86_64/"$runtime" \
  --socket=wayland --socket=fallback-x11 --socket=pulseaudio --share=network \
  --share=ipc --device=dri --own-name="$identifier.SingleInstance" --own-name=org.mpris.MediaPlayer2.OpenShelf \
  --talk-name=org.kde.StatusNotifierWatcher --talk-name=org.freedesktop.Notifications "$build"
flatpak build-export --update-appstream "$work/repo" "$build" stable
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$work/repo" "$work/app.flatpak" "$id" stable
export FLATPAK_USER_DIR="$work/verify"
flatpak --user list >/dev/null
flatpak build-import-bundle "$FLATPAK_USER_DIR/repo" "$work/app.flatpak"
flatpak repo --metadata="app/$id/x86_64/stable" "$FLATPAK_USER_DIR/repo" | grep -Fx "name=$id"
mv "$work/app.flatpak" "$bundle"
echo "Built $bundle"
