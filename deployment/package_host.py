"""Build a self-contained upload for a Docker-enabled VPS, excluding any local database."""
import argparse
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
DEPLOY_FILES = (
    "Dockerfile", "Dockerfile.dockerignore", "compose.yaml", "Caddyfile", ".env.example",
    "requirements-host.txt", "server.py", "accounts.py", "HOSTINGER-FA.md", "UNIVERSITY-FA.md",
)


def build(web, setup, output, device):
    for required in ("index.html", "manifest.webmanifest", "service-worker.js"):
        if not (web / required).is_file():
            raise SystemExit(f"Missing {required}. Use the distribution build.")
    if "manifest.webmanifest" not in (web / "index.html").read_text(encoding="utf-8"):
        raise SystemExit("The selected frontend is a development build.")
    if not setup.is_file() or setup.read_bytes()[:2] != b"MZ":
        raise SystemExit("Build the Windows installer before creating the host archive.")
    if not (device / "offline/application.zip").is_file() or not (device / "service-worker.js").is_file():
        raise SystemExit("Build the self-contained device demo first.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, suffix=".zip", delete=False) as tmp:
        temporary = Path(tmp.name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
            for name in DEPLOY_FILES:
                record = Path("deployment") / name
                archive.write(ROOT / record, record.as_posix())
            app = ROOT / "backend" / "app"
            for path in sorted([app / "schema.sql", *app.rglob("*.py")]):
                if path.name != "seed.py":
                    archive.write(path, path.relative_to(ROOT).as_posix())
            for path in sorted(web.rglob("*")):
                rel = path.relative_to(web)
                if not path.is_file() or rel.parts[0] == "downloads":
                    continue
                if path.suffix.lower() not in (".html", ".js", ".css", ".webp", ".png", ".ico", ".svg", ".webmanifest", ".txt"):
                    continue
                archive.write(path, "frontend/dist/" + rel.as_posix())
            archive.write(setup, "frontend/dist/downloads/Inventro-Setup.exe")
            for path in sorted(device.rglob("*")):
                if path.is_file():
                    archive.write(path, "frontend/dist/demo/" + path.relative_to(device).as_posix())
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--web", type=Path, required=True)
    cli.add_argument("--installer", type=Path, required=True)
    cli.add_argument("--device", type=Path, required=True)
    cli.add_argument("--output", type=Path, required=True)
    args = cli.parse_args()
    build(args.web, args.installer, args.output, args.device)
