"""Check the six desktop installers and release notices against GitHub digests.

Run with --write to generate SHA256SUMS, then upload all eight files and run
again without arguments. The verification mode uses a logged-in GitHub CLI.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--write", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
directory = root / "releases"
version = json.loads((root / "package.json").read_text())["version"]
prefix = f"OpenShelf-Audiobooks-{version}"
names = sorted([
    f"openshelf-audiobooks-{version}-1.x86_64.rpm",
    f"openshelf-audiobooks_{version}_amd64.deb",
    f"{prefix}-x86_64.AppImage",
    f"{prefix}-x86_64.flatpak",
    f"{prefix}-windows-x64-setup.exe",
    f"{prefix}-macos-universal.dmg",
    f"{prefix}-notices.zip",
])


def digest(name):
    path = directory / name
    if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
        raise SystemExit(f"Missing or invalid release file {name}")
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


sums = {name: digest(name) for name in names}
manifest = "".join(f"{value}  {name}\n" for name, value in sums.items()).encode()
if args.write:
    (directory / "SHA256SUMS").write_bytes(manifest)
    print(f"Wrote checksums for {len(sums)} files")
else:
    if (directory / "SHA256SUMS").read_bytes() != manifest:
        raise SystemExit("Local SHA256SUMS differs from the release files")
    sums["SHA256SUMS"] = digest("SHA256SUMS")
    release = json.loads(subprocess.check_output([
        "gh", "release", "view", f"v{version}",
        "--repo", "yuki98238-star/openshelf-audiobooks",
        "--json", "assets,tagName,url,isDraft"
    ]))
    assets = {asset["name"]: asset for asset in release["assets"]}
    if assets.keys() != sums.keys() or len(assets) != len(release["assets"]):
        raise SystemExit(f"Release asset mismatch {sums.keys() ^ assets.keys()}")
    for name, expected in sums.items():
        asset = assets[name]
        if (asset["state"] != "uploaded" or asset["digest"] != "sha256:" + expected
                or asset["size"] != (directory / name).stat().st_size):
            raise SystemExit(f"GitHub digest, state or size mismatch for {name}")
        print(f"Verified {name}")
    print("Draft" if release["isDraft"] else "Published", release["url"])
