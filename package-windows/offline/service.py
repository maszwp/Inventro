"""Run Inventro's existing API over the desktop process's private pipes."""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from app import create_app


def store_database(directory):
    directory.mkdir(parents=True, exist_ok=True)
    database = directory / "store.db"
    if database.exists():
        return database
    # A failed or interrupted first launch must never leave a partially seeded store.
    with tempfile.NamedTemporaryFile(dir=directory, suffix=".new", delete=False) as target:
        staged = Path(target.name)
    try:
        shutil.copyfile(Path(__file__).parent / "instance" / "starter.db", staged)
        try:
            os.rename(staged, database)  # On Windows an existing destination is preserved.
        except FileExistsError:
            pass
    finally:
        staged.unlink(missing_ok=True)
    return database


def reply(value):
    sys.stdout.buffer.write(json.dumps(value, separators=(",", ":")).encode("ascii") + b"\n")
    sys.stdout.buffer.flush()


def main():
    database = store_database(Path(sys.argv[1]) / "data")
    application = create_app({"DATABASE": str(database), "CORS_ORIGINS": "", "TOKEN_HOURS": 8})
    client = application.test_client(use_cookies=False)
    if client.get("/api/categories").status_code != 200:
        raise RuntimeError("The catalogue database could not be opened.")
    reply({"ready": True})
    for line in sys.stdin.buffer:
        request = json.loads(line)
        headers = {"Content-Type": "application/json", "Authorization": request["authorization"]}
        with client.open(request["path"], method=request["method"], data=request["body"].encode("utf-8"),
                         headers=headers) as response:
            reply({"id": request["id"], "status": response.status_code,
                   "type": response.content_type, "body": response.get_data(as_text=True)})


if __name__ == "__main__":
    main()
