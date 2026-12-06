"""Use the project's existing Flask routes with SQLite inside the device worker."""
import json

from app import create_app

DEVICE_DB = "/inventro/store.db"
application = create_app({"DATABASE": DEVICE_DB, "CORS_ORIGINS": "", "TESTING": False})
client = application.test_client(use_cookies=False)


def handle_request(request_json):
    request = json.loads(request_json)
    if not request["path"].startswith("/api/") or request["method"] not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
        raise ValueError("Invalid device request")
    response = client.open(
        request["path"], method=request["method"], data=request["body"],
        headers={"Authorization": request["token"], "Content-Type": "application/json"},
    )
    try:
        return json.dumps({"status": response.status_code, "type": response.content_type,
                           "body": response.get_data(as_text=True)})
    finally:
        response.close()
