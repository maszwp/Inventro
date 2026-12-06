"""Build a single offline x64 Windows installer using the project's frontend and Flask API."""
import argparse
import base64
import hashlib
import os
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

SOURCE = Path(__file__).resolve().parent
ROOT = SOURCE.parents[1]
ELECTRON = "45.6.1"
ELECTRON_DIGEST = "e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d"
RCEDIT_DIGEST = base64.b64decode(
    "dgysxaeXZ4snLpPjn8aVtHvZDCx+aRcvZbaWBgl1poU6OPustMvOkj9a9ZqASQ6i5Y5szJ13LSvglEOwrmgUxA=="
).hex()
LIBRARIES = ("Flask", "Werkzeug", "Jinja2", "MarkupSafe", "itsdangerous", "Click", "blinker")


def digest(path, algorithm):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def fetch(path, url, algorithm, expected):
    if path.is_file() and digest(path, algorithm) == expected:
        return path
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
    try:
        subprocess.run(["curl.exe", "--fail", "--location", "--silent", "--show-error",
                        "--retry", "2", "--connect-timeout", "15", "--max-time", "600",
                        "--output", str(temporary), url], check=True)
        if digest(temporary, algorithm) != expected:
            raise RuntimeError(f"Incorrect checksum for {path.name}")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


def package_python(core):
    # A private _pth isolates the runtime from the recipient's PATH and Python installation.
    prefix = Path(sys.base_prefix)
    core.mkdir(parents=True)
    for name in ("python.exe", "python3.dll", "python312.dll", "vcruntime140.dll",
                 "vcruntime140_1.dll", "LICENSE.txt"):
        shutil.copy2(prefix / name, core / name)
    native = core / "DLLs"
    native.mkdir()
    for file in (prefix / "DLLs").iterdir():
        if file.suffix.lower() in {".pyd", ".dll"} and not file.name.startswith(("_test", "tcl", "tk", "_tkinter")):
            shutil.copy2(file, native / file.name)
    library = prefix / "Lib"
    omit = {"site-packages", "__pycache__", "test", "tests", "idlelib", "tkinter", "turtledemo", "ensurepip"}
    with ZipFile(core / "python312.zip", "w", ZIP_DEFLATED) as archive:
        for folder, dirs, names in os.walk(library):
            dirs[:] = [name for name in dirs if name not in omit]
            for name in names:
                file = Path(folder) / name
                if file.suffix == ".py" or name.startswith("LICENSE"):
                    archive.write(file, file.relative_to(library).as_posix())
    with ZipFile(core / "packages.zip", "w", ZIP_DEFLATED) as archive:
        directories = set()
        for name in (*LIBRARIES, "colorama"):
            try:
                package = distribution(name)
            except PackageNotFoundError:
                if name == "colorama":  # Optional for console colouring on some Click versions.
                    continue
                raise
            for entry in package.files or ():
                rel = Path(str(entry))
                if rel.is_absolute() or ".." in rel.parts:
                    continue
                metadata = rel.parts[0].endswith(".dist-info")
                if rel.suffix == ".py" or (metadata and (rel.name == "METADATA" or "license" in str(rel).lower())):
                    # zipimport needs explicit directory entries for namespace packages such as flask.sansio.
                    for parent in reversed(rel.parents):
                        if parent.parts and parent not in directories:
                            archive.mkdir(parent.as_posix())
                            directories.add(parent)
                    archive.write(package.locate_file(entry), rel.as_posix())
    (core / "python312._pth").write_text("python312.zip\nDLLs\npackages.zip\n.\n", encoding="ascii")
    backend = ROOT / "backend"
    for file in (backend / "app").rglob("*"):
        if file.suffix in {".py", ".sql"} and file.name != "seed.py":
            dest = core / file.relative_to(backend)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, dest)
    shutil.copy2(SOURCE / "service.py", core)
    sys.path.insert(0, str(backend))
    from app.db import init_db
    from app.seed import seed

    starter = core / "instance" / "starter.db"
    starter.parent.mkdir()
    init_db(str(starter))
    seed(str(starter))


def build(cache, output):
    if sys.platform != "win32" or sys.version_info[:2] != (3, 12) or struct.calcsize("P") != 8:
        raise SystemExit("Build on Windows with x64 CPython 3.12 and the backend requirements.")
    cache.mkdir(parents=True, exist_ok=True)
    binary = fetch(cache / f"electron-{ELECTRON}-win32-x64.zip",
                   f"https://github.com/electron/electron/releases/download/v{ELECTRON}/electron-v{ELECTRON}-win32-x64.zip",
                   "sha256", ELECTRON_DIGEST)
    editor = fetch(cache / "rcedit.tgz", "https://registry.npmjs.org/rcedit/-/rcedit-5.0.2.tgz",
                   "sha512", RCEDIT_DIGEST)
    with tempfile.TemporaryDirectory(prefix="inventro-offline-") as work:
        work = Path(work)
        payload = work / "payload"
        with ZipFile(binary) as archive:
            archive.extractall(payload)
        (payload / "resources" / "default_app.asar").unlink(missing_ok=True)
        executable = payload / "Inventro.exe"
        (payload / "electron.exe").rename(executable)
        icon = ROOT / "package-windows" / "client" / "Inventro.ico"
        edit = work / "rcedit.exe"
        with tarfile.open(editor) as archive:
            edit.write_bytes(archive.extractfile("package/bin/rcedit-x64.exe").read())
        subprocess.run([str(edit), str(executable), "--set-icon", str(icon),
                        "--set-file-version", "2.0.0.0", "--set-product-version", "2.0.0.0",
                        "--set-version-string", "ProductName", "Inventro",
                        "--set-version-string", "FileDescription", "Inventro Offline",
                        "--set-version-string", "CompanyName", "Inventro",
                        "--set-version-string", "OriginalFilename", "Inventro.exe"], check=True)
        app = payload / "resources" / "app"
        app.mkdir()
        for name in ("package.json", "main.cjs", "backend.cjs"):
            shutil.copy2(SOURCE / name, app / name)
        shutil.copy2(icon, app)
        frontend = ROOT / "frontend"
        web = app / "web"
        subprocess.run(["node", str(frontend / "node_modules/typescript/bin/tsc"), "--noEmit"], cwd=frontend, check=True)
        subprocess.run(["node", str(frontend / "node_modules/vite/bin/vite.js"), "build", "--mode", "desktop",
                        "--outDir", str(web)], cwd=frontend, check=True)
        for unused in ("manifest.webmanifest", "service-worker.js"):
            (web / unused).unlink(missing_ok=True)
        package_python(payload / "resources" / "store")
        # Exercise the isolated native runtime before making a distributable EXE.
        core = payload / "resources" / "store"
        probe = subprocess.run([str(core / "python.exe"), "-I", "-B", str(core / "service.py"), str(work / "probe")],
                               input=b'{"id":1,"path":"/api/categories","method":"GET","body":"","authorization":""}\n',
                               stdout=subprocess.PIPE, check=True, timeout=45)
        if b'"ready":true' not in probe.stdout or b'Phone Cases' not in probe.stdout:
            raise RuntimeError("The bundled local catalogue failed its startup check.")
        subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                        str(ROOT / "package-windows/installer/Build-Installer.ps1"),
                        "-PayloadDir", str(payload), "-OutputExe", str(output.resolve())], check=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "inventro-windows-offline")
    cli.add_argument("--output", type=Path, default=ROOT / "release" / "Inventro-Setup.exe")
    args = cli.parse_args()
    build(args.cache, args.output)
