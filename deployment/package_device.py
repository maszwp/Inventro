"""Package the real store API for offline use in a browser, with a synthetic SQLite store."""
import argparse
import base64
import hashlib
import json
import os
import py_compile
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from importlib.metadata import distribution
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "deployment" / "device"
VERSION = "0.27.7"
RUNTIME_SHA512 = base64.b64decode("RUSVJlhQdfWfgO9hVHCiXoG+nVZQRS5D9FzgpLJ/VcgGBLSAKoPL8kTiOikxbHQm1kRISeWUBdulEgO26qpSRA==").hex()
CORE = ("pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")
PACKAGES = ("sqlite3", "hashlib", "ssl", "openssl")
PYTHON_LIBRARIES = ("Flask", "Werkzeug", "Jinja2", "MarkupSafe", "itsdangerous", "click", "blinker")


def verified(cache, filename, algorithm, expected, urls):
    dest = cache / filename
    if dest.exists() and hashlib.new(algorithm, dest.read_bytes()).hexdigest() == expected:
        return dest
    for url in urls:
        try:
            with urllib.request.urlopen(url, timeout=90) as resource:
                data = resource.read()
            if hashlib.new(algorithm, data).hexdigest() != expected:
                raise ValueError(f"Incorrect digest for {filename}")
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as handle:
                handle.write(data)
            os.replace(handle.name, dest)
            return dest
        except OSError as error:
            print(f"{url}: {error}", file=sys.stderr)
    raise SystemExit(f"Could not download verified {filename}")


def package_runtime(cache, output):
    cache.mkdir(parents=True, exist_ok=True)
    name = f"pyodide-{VERSION}.tgz"
    tar = verified(cache, name, "sha512", RUNTIME_SHA512, [f"https://registry.npmjs.org/pyodide/-/{name}"])
    with tarfile.open(tar) as archive:
        for file in CORE:
            (output / file).write_bytes(archive.extractfile("package/" + file).read())
    lock = json.loads((output / "pyodide-lock.json").read_bytes())["packages"]
    for key in PACKAGES:
        record = lock[key]
        filename = record["file_name"]
        urls = [f"https://{host}/pyodide/v{VERSION}/full/{filename}"
                for host in ("cdn.jsdelivr.net", "testingcf.jsdelivr.net", "gcore.jsdelivr.net")]
        shutil.copyfile(verified(cache, filename, "sha256", record["sha256"], urls), output / filename)


def package_api(output):
    if sys.version_info[:2] != (3, 12):
        raise SystemExit("Use Python 3.12 to compile the offline API for the pinned Pyodide runtime.")
    sys.path.insert(0, str(ROOT / "backend"))
    from app.db import init_db
    from app.seed import seed

    with tempfile.TemporaryDirectory(prefix="inventro-seed-") as work, ZipFile(output, "w", ZIP_DEFLATED) as archive:
        synthetic = Path(work) / "demo.db"
        init_db(str(synthetic))
        seed(str(synthetic))
        archive.write(synthetic, "demo.db")
        for path in sorted((ROOT / "backend/app").rglob("*")):
            rel = path.relative_to(ROOT / "backend")
            if path.suffix == ".py" and path.name != "seed.py":
                bytecode = Path(work) / rel.with_suffix(".pyc")
                bytecode.parent.mkdir(parents=True, exist_ok=True)
                py_compile.compile(str(path), str(bytecode), "/inventro/" + rel.as_posix(), doraise=True)
                archive.write(bytecode, rel.with_suffix(".pyc").as_posix())
            elif path.suffix == ".sql":
                archive.write(path, rel.as_posix())
        bridge = Path(work) / "bridge.pyc"
        py_compile.compile(str(SOURCES / "bridge.py"), str(bridge), "/inventro/bridge.py", doraise=True)
        archive.write(bridge, "bridge.pyc")
        for name in PYTHON_LIBRARIES:
            package = distribution(name)
            for entry in package.files or ():
                rel = Path(str(entry))
                if rel.is_absolute() or ".." in rel.parts:
                    continue
                metadata = rel.parts[0].endswith(".dist-info")
                if rel.suffix == ".py" or (metadata and (rel.name == "METADATA" or "license" in str(rel).lower())):
                    archive.write(package.locate_file(entry), rel.as_posix())


def build(web, cache, out_zip):
    if "manifest.webmanifest" not in (web / "index.html").read_text(encoding="utf-8"):
        raise ValueError("Build the device frontend first.")
    offline = web / "offline"
    offline.mkdir(exist_ok=True)
    package_runtime(cache, offline)
    package_api(offline / "application.zip")
    shutil.copyfile(SOURCES / "worker.js", offline / "worker.js")
    for file in (SOURCES / "licenses").glob("*.txt"):
        shutil.copyfile(file, offline / file.name)
    manifest_path = web / "manifest.webmanifest"
    manifest = json.loads(manifest_path.read_bytes())
    manifest.update(name="Inventro Demo", short_name="Inventro Demo", start_url="./#shop", id="./")
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    files = sorted(p for p in web.rglob("*") if p.is_file() and p.name != "service-worker.js")
    paths = [p.relative_to(web).as_posix() for p in files]
    template = (SOURCES / "service-worker.js").read_text(encoding="utf-8")
    version = hashlib.sha256(template.encode())
    for name, file in zip(paths, files):
        version.update(name.encode())
        version.update(hashlib.sha256(file.read_bytes()).digest())
    (web / "service-worker.js").write_text(template.replace("__ASSETS__", json.dumps(paths)).replace("__CACHE_ID__", version.hexdigest()[:20]), encoding="utf-8")
    out_zip.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=out_zip.parent, suffix=".zip", delete=False) as handle:
        temp = Path(handle.name)
    try:
        with ZipFile(temp, "w", ZIP_DEFLATED) as archive:
            for file in [*files, web / "service-worker.js"]:
                archive.write(file, file.relative_to(web).as_posix())
        os.replace(temp, out_zip)
    finally:
        temp.unlink(missing_ok=True)
    print(f"Packaged {len(files)+1} files for offline installation.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--web", type=Path, required=True)
    cli.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "inventro-device-build")
    cli.add_argument("--zip", type=Path, required=True)
    args = cli.parse_args()
    build(args.web, args.cache, args.zip)
