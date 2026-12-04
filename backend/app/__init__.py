import os
from pathlib import Path

import click
from flask import Flask, jsonify, request

from .db import close_db, init_db
from .errors import register_error_handlers


def create_app(test_config=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_mapping(
        DATABASE=os.environ.get("STORE_DB", str(Path(app.instance_path) / "store.db")),
        TOKEN_HOURS=int(os.environ.get("TOKEN_HOURS", 8)),
        # comma separated list, e.g. "http://localhost:3000,http://localhost:5173"
        CORS_ORIGINS=os.environ.get("CORS_ORIGINS", "*"),
    )
    app.json.sort_keys = False
    if test_config:
        app.config.update(test_config)

    Path(app.instance_path).mkdir(parents=True, exist_ok=True)
    if not Path(app.config["DATABASE"]).exists() or app.config.get("TESTING"):
        init_db(app.config["DATABASE"])

    app.teardown_appcontext(close_db)
    register_error_handlers(app)
    _setup_cors(app)

    from .routes import admin_catalog, admin_inventory, admin_orders, admin_suppliers
    from .routes import auth_routes, cart, catalog, orders, staff

    for module in (auth_routes, catalog, cart, orders, staff,
                   admin_catalog, admin_inventory, admin_suppliers, admin_orders):
        app.register_blueprint(module.bp)

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok"})

    @app.cli.command("init-db")
    def init_db_command():
        """Create the tables (keeps existing data)."""
        init_db(app.config["DATABASE"])
        click.echo("Database ready: " + app.config["DATABASE"])

    @app.cli.command("seed")
    def seed_command():
        """Insert sample data (only into an empty database)."""
        from .seed import seed
        click.echo(seed(app.config["DATABASE"]))

    return app


def _setup_cors(app):
    origins = [o.strip() for o in app.config["CORS_ORIGINS"].split(",") if o.strip()]

    @app.before_request
    def preflight():
        if request.method == "OPTIONS":
            return app.make_default_options_response()

    @app.after_request
    def add_cors_headers(response):
        origin = request.headers.get("Origin")
        if origin and ("*" in origins or origin in origins):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        return response
