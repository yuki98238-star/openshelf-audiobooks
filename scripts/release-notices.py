"""Assemble a companion ZIP of license files for the release.

Use cargo fetch --locked and npm ci first. Cargo packages sometimes omit
workspace-level licenses. When needed this uses the exact repository commit
recorded by cargo package, restricted to known upstream repositories.
"""
from pathlib import Path
import json
import re
import subprocess
import urllib.error
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text())["version"]
data = json.loads(subprocess.check_output([
    "cargo", "metadata", "--format-version=1", "--offline", "--locked",
    "--manifest-path", str(root / "src-tauri/Cargo.toml")
]))
packages = [item for item in data["packages"] if item["source"]]
package_dirs = {
    item["name"]: Path(item["manifest_path"]).parent for item in packages
}
license_prefixes = ("license", "licence", "copying", "notice", "copyright")
missing_upstreams = {
    "dropbox/rust-alloc-no-stdlib", "madsmtm/objc2", "OpenByteDev/dlopen2",
    "boinkor-net/governor", "wravery/webview2-rs"
}
cache = {}


def license_files(directory):
    return {
        path.name: path.read_bytes() for path in sorted(directory.iterdir())
        if path.is_file() and not path.is_symlink()
        and path.name.lower().startswith(license_prefixes)
    }


def fetch_workspace_license(item, directory):
    repo = (item["repository"] or "").removeprefix("https://github.com/").removesuffix(".git")
    if repo not in missing_upstreams:
        return {}
    sha = json.loads((directory / ".cargo_vcs_info.json").read_text())["git"]["sha1"]
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Invalid workspace commit")
    if (repo, sha) in cache:
        return cache[repo, sha]
    for filename in ("LICENSE", "LICENSE-MIT", "LICENSE.md", "LICENSE.txt"):
        url = f"https://raw.githubusercontent.com/{repo}/{sha}/{filename}"
        try:
            with urllib.request.urlopen(url, timeout=20) as response:
                content = response.read(131072)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                continue
            raise
        if len(content) >= 131072 or b"<html" in content.lower():
            raise ValueError(f"Unexpected license file at {url}")
        cache[repo, sha] = {filename: content}
        return cache[repo, sha]
    raise RuntimeError(f"Could not find the workspace license for {repo} at {sha}")


def notices(item):
    path = Path(item["manifest_path"]).parent
    files = license_files(path)
    if files:
        return files
    # These exact crates declare an MIT license and its author in Cargo.toml,
    # with no standalone text in the published sources. Provide the standard
    # MIT grant alongside the original package manifest for attribution.
    if (item["name"], item["version"]) in {
        ("block", "0.1.6"), ("dispatch", "0.2.0"), ("malloc_buf", "0.0.6"),
    } and item["license"] == "MIT" and item["authors"] == ["Steven Sheldon"]:
        license_text = (root / "LICENSE").read_text().split("Permission is hereby granted", 1)[1]
        return {
            "LICENSE-MIT.txt": ("MIT License\n\nCopyright (c) Steven Sheldon\n\n"
                                "Permission is hereby granted" + license_text).encode(),
            "Cargo.toml": (path / "Cargo.toml").read_bytes(),
        }
    if item["name"] == "libappindicator-sys":
        return license_files(package_dirs["libappindicator"])
    if item["license"] == "MPL-2.0":
        return {"LICENSE-MPL-2.0": (package_dirs["cssparser"] / "LICENSE").read_bytes()}
    files = fetch_workspace_license(item, path)
    if files:
        return files
    if "Apache-2.0" in item["license"]:
        return {"LICENSE-APACHE-2.0": (root / "node_modules/@tauri-apps/api/LICENSE-APACHE-2.0").read_bytes()}
    raise RuntimeError(f"Review the license for {item['name']}")


dest = root / "releases" / f"OpenShelf-Audiobooks-{version}-notices.zip"
dest.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(dest.with_suffix(".tmp"), "w", zipfile.ZIP_DEFLATED) as archive:
    for path in sorted((root / "public/licenses").glob("*.txt")):
        archive.write(path, path.name)
    index = ["Component\tVersion\tDeclared licenses\tSource"]
    for item in packages:
        name, rev = item["name"], item["version"]
        source = f"https://crates.io/api/v1/crates/{name}/{rev}/download"
        index.append(f"{name}\t{rev}\t{item['license']}\t{source}")
        for filename, content in notices(item).items():
            archive.writestr(f"crates/{name}-{rev}/{filename}", content)
    archive.writestr("rust-components.tsv", "\n".join(index) + "\n")
    archive.writestr("README.txt", (
        f"OpenShelf Audiobooks {version}\n\n"
        "OpenShelf code is distributed under the MIT License.\n"
        "This archive includes third-party notices for the bundled frontend and "
        "the complete Cargo lockfile, including build, test and platform-specific crates. "
        "The component list links to each unmodified Rust package source. "
        "The set of dependencies actually used varies by platform. "
        "The Linux AppImage includes its own system library notices under usr/share/doc. "
        "The Flatpak uses the GNOME platform runtime. "
        "These notices do not cover audiobook recordings or provider artwork.\n"
    ))
dest.with_suffix(".tmp").replace(dest)
print(f"Created {dest.name} with {len(packages)} Rust package entries")
