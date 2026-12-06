"""Create a store owner or staff account from the server console."""
import argparse
from getpass import getpass
import os
from pathlib import Path
import sqlite3

from werkzeug.security import generate_password_hash

from app.db import init_db
from app.validators import strong_password, valid_email


def create_team_account(database, role, name, email, password):
    name = name.strip()
    email = email.strip().lower()
    if role not in ("admin", "staff") or not (1 <= len(name) <= 100):
        raise ValueError("Choose admin or staff, and a name of 1–100 characters.")
    if len(email) > 120 or not valid_email(email):
        raise ValueError("Enter a valid email address (maximum 120 characters).")
    if not strong_password(password) or not 12 <= len(password) <= 128:
        raise ValueError("Use 12–128 characters, including a letter and a number.")
    database.parent.mkdir(parents=True, exist_ok=True)
    init_db(str(database))
    with sqlite3.connect(database) as db:
        db.execute("INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
                   (name, email, generate_password_hash(password), role))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=["admin", "staff"])
    args = parser.parse_args()
    name = input("Full name: ")
    email = input("Email: ")
    password = getpass("Password: ")
    if getpass("Repeat password: ") != password:
        parser.exit(1, "Passwords do not match.\n")
    try:
        create_team_account(Path(os.environ["STORE_DB"]), args.role, name, email, password)
    except ValueError as error:
        parser.exit(1, str(error) + "\n")
    except sqlite3.IntegrityError:
        parser.exit(1, "This account already exists.\n")
    print("Account created.")


if __name__ == "__main__":
    main()
