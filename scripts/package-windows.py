#!/usr/bin/env python3
"""Build the x64 Windows installer from a compiled dist and a pinned Electron ZIP.

Usage on macOS: python3 scripts/package-windows.py path/to/electron-win32-x64.zip
Requires clang, lld-link (or rust-lld), and sips.
"""
import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = "resources/app/"
META = json.loads((ROOT / "package.json").read_text())
VERSION = META["version"]
IMPORTS = {
    "kernel32": "GetModuleFileNameW GetSystemDirectoryW GetTempFileNameW DeleteFileW "
                "CreateDirectoryW GetFileAttributesW MoveFileW CreateProcessW WaitForSingleObject "
                "GetExitCodeProcess CloseHandle ExitProcess",
    "user32": "MessageBoxW",
    "shell32": "SHGetFolderPathW SHFileOperationW ShellExecuteW",
    "ole32": "CoInitialize CoUninitialize CoCreateInstance",
    "msvcrt": "_wfopen _fseeki64 fread fwrite fclose swprintf_s wcslen memset",
}


def digest(path):
    with path.open("rb") as data:
        sha = hashlib.sha256()
        for block in iter(lambda: data.read(1024 * 1024), b""):
            sha.update(block)
        return sha.hexdigest()


def resource(kind, ident, data):
    header = struct.pack("<IIHHHHIHHII", len(data), 32, 65535, kind, 65535, ident,
                         0, 0x1030, 0x0409, 0, 0)
    return header + data + bytes(-len(data) % 4)


def icons(temp):
    images = []
    for size in (16, 32, 48, 256):
        path = temp / f"icon-{size}.png"
        subprocess.run(["sips", "-z", str(size), str(size), "-s", "format", "png",
                        str(ROOT / "public/art/deepsearch-512.png"), "--out", str(path)],
                       check=True, stdout=subprocess.DEVNULL)
        images.append((size, path.read_bytes()))
    header = struct.pack("<HHH", 0, 1, len(images))
    ico = bytearray(header)
    group = bytearray(header)
    offsets = 6 + 16 * len(images)
    sections = [struct.pack("<IIHHHHIHHII", 0, 32, 65535, 0, 65535, 0, 0, 0, 0, 0, 0)]
    for n, (size, content) in enumerate(images, 1):
        desc = struct.pack("<BBBBHHI", size % 256, size % 256, 0, 0, 1, 32, len(content))
        ico.extend(desc + struct.pack("<I", offsets))
        group.extend(desc + struct.pack("<H", n))
        sections.append(resource(3, n, content))
        offsets += len(content)
    (temp / "OOton.ico").write_bytes(ico + b"".join(b for _, b in images))
    (temp / "setup.res").write_bytes(b"".join(sections) + resource(14, 1, group))


def package(runtime, temp):
    electron = ROOT / "node_modules/electron"
    version = json.loads((electron / "package.json").read_text())["version"]
    expected = json.loads((electron / "checksums.json").read_text())[f"electron-v{version}-win32-x64.zip"]
    if digest(runtime) != expected:
        raise ValueError("Electron Windows runtime checksum mismatch")
    zip_path = temp / "payload.zip"
    seed = temp / "threat-domains.txt"
    subprocess.run(["node", str(ROOT / "scripts/build-threat-seed.cjs"), str(seed)], check=True)
    with zipfile.ZipFile(runtime) as official, zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=4) as out:
        for notice in (ROOT / "vendor/threat-list").iterdir():
            out.write(notice, "resources/licenses/threat-list/" + notice.name)
        out.write(seed, APP + "electron/threat-domains.txt")
        for entry in official.infolist():
            if entry.filename == "resources/default_app.asar":
                continue
            name = "OOton.exe" if entry.filename == "electron.exe" else entry.filename
            with official.open(entry) as src, out.open(name, "w") as dst:
                shutil.copyfileobj(src, dst, length=1024 * 1024)
        out.write(temp / "OOton.ico", "OOton.ico")
        out.writestr(APP + "package.json", json.dumps({k: META[k] for k in ("name", "productName", "version", "main")}))
        native_mac = {"page-assistant", "owner-auth", "screen-reader", "qwen-affine.dylib"}
        for path in sorted((ROOT / "dist").rglob("*")):
            if path.is_file() and path.name not in native_mac and not path.name.startswith("."):
                out.write(path, APP + path.relative_to(ROOT).as_posix())
        for path in sorted((ROOT / "electron").iterdir()):
            if path.suffix in {".mjs", ".cjs", ".html", ".css", ".py"} and path.name != "build-assistant.cjs":
                out.write(path, APP + path.relative_to(ROOT).as_posix())
        for folder in ("vendor/screen-ocr", "node_modules/saxes", "node_modules/xmlchars"):
            for path in sorted((ROOT / folder).rglob("*")):
                if path.is_file() and not path.name.startswith("."):
                    out.write(path, APP + path.relative_to(ROOT).as_posix())
        for name in META["dependencies"]:
            for path in sorted((ROOT / "node_modules" / name).glob("LICENSE*")):
                if path.is_file():
                    out.write(path, f"resources/licenses/{name}/{path.name}")
    with zipfile.ZipFile(zip_path) as out:
        if out.testzip() or out.read("version").decode().strip() != version:
            raise ValueError("Invalid Windows package")
        for name in ["OOton.exe", APP + "dist/index.html", APP + "dist/art/ooton-glass.png", APP + META["main"]]:
            out.getinfo(name)
    return zip_path


def bootstrap(temp, build_id):
    ld = shutil.which("lld-link")
    if not ld:
        sysroot = Path(subprocess.check_output(["rustc", "--print", "sysroot"], text=True).strip())
        ld = str(next(sysroot.glob("lib/rustlib/*/bin/gcc-ld/lld-link")))
    for dll, exports in IMPORTS.items():
        (temp / f"{dll}.def").write_text(f"LIBRARY {dll}.dll\nEXPORTS\n" + "\n".join(exports.split()) + "\n")
        subprocess.run([ld, "/lib", "/machine:x64", f"/def:{dll}.def", f"/out:{dll}.lib"], cwd=temp, check=True)
    subprocess.run(["clang", "--target=x86_64-pc-windows-msvc", "-Oz", "-Wall", "-Werror",
                    "-ffreestanding", "-fno-stack-protector", "-Wno-ignored-attributes",
                    f'-DVERSION=L"{VERSION}"', f'-DBUILD_ID=L"{VERSION}-{build_id}"',
                    "-c", str(ROOT / "scripts/windows/setup.c"), "-o", "setup.obj"], cwd=temp, check=True)
    subprocess.run([ld, "/entry:entry", "/subsystem:windows", "/machine:x64", "/nodefaultlib",
                    "/dynamicbase", "/nxcompat", "/out:setup.exe", "setup.obj", "setup.res",
                    *(dll + ".lib" for dll in IMPORTS)], cwd=temp, check=True)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    runtime = Path(sys.argv[1]).resolve()
    destination = ROOT / "release/brand-120" / f"OOton-{VERSION}-Setup.exe"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".win-stage-") as tmp:
        temp = Path(tmp)
        icons(temp)
        payload = package(runtime, temp)
        bootstrap(temp, digest(payload)[:16])
        output = temp / "release.exe"
        with output.open("wb") as combined:
            for part in (temp / "setup.exe", payload):
                with part.open("rb") as src:
                    shutil.copyfileobj(src, combined)
            combined.write(struct.pack("<Q", payload.stat().st_size))
        output.replace(destination)
    print(f"{digest(destination)}  {destination.name}")


if __name__ == "__main__":
    main()
