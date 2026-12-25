"""Create the admin credentials.

    python -m backend.hash_password

Copy the two printed lines into your `.env` file (or your host's environment variables).
"""
import getpass
import secrets
import sys

from .auth import hash_password


def main() -> None:
    password = getpass.getpass("New admin password (at least 12 characters): ")
    if len(password) < 12:
        sys.exit("Password is too short. Use at least 12 characters.")
    if getpass.getpass("Type it again: ") != password:
        sys.exit("The two passwords do not match.")
    print("\nAdd these lines to .env (keep them secret):\n")
    print(f"ADMIN_PASSWORD_HASH={hash_password(password)}")
    print(f"SECRET_KEY={secrets.token_urlsafe(48)}")


if __name__ == "__main__":
    main()
