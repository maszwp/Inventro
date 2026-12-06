"""Serve the shared Inventro API and its installable web client at one origin."""
import os
from pathlib import Path

from flask import abort, request, send_from_directory

from app import create_app


def create_service():
    database = Path(os.environ["STORE_DB"]).resolve()
    database.parent.mkdir(parents=True, exist_ok=True)
    web = Path(os.environ.get("INVENTRO_WEB", Path(__file__).parent / "web")).resolve()
    if not (web / "manifest.webmanifest").is_file() or not (web / "index.html").is_file():
        raise RuntimeError("The installable Inventro web build is missing.")
    app = create_app({"DATABASE": str(database), "CORS_ORIGINS": "", "MAX_CONTENT_LENGTH": 1024 * 1024})

    @app.get("/")
    @app.get("/demo/")
    @app.get("/<path:asset>")
    def page(asset="index.html"):
        if request.path == "/demo/":
            asset = "demo/index.html"
        if asset.startswith("api/") or asset == "api":
            abort(404)
        if asset == "downloads/Inventro-Setup.exe":
            return send_from_directory(web, asset, as_attachment=True, download_name="Inventro-Setup.exe")
        mime = "application/manifest+json" if asset.endswith("manifest.webmanifest") else None
        return send_from_directory(web, asset, mimetype=mime)

    @app.after_request
    def response_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if request.path.startswith("/assets/") and response.status_code in (200, 304):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers["Cache-Control"] = "no-store"
        return response

    return app
