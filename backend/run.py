"""Start the API:  python run.py   ->  http://localhost:5000/api/health"""
import os

from app import create_app
from app.seed import seed

app = create_app()

if __name__ == "__main__":
    print(seed(app.config["DATABASE"]))
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=os.environ.get("FLASK_DEBUG") == "1")
