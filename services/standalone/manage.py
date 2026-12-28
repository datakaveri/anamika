"""Accounts for the single-server setup.

    docker compose exec server python manage.py add <username>       asks for a password
    docker compose exec server python manage.py remove <username>
    docker compose exec server python manage.py list
"""
import getpass
import re
import sys

import auth


def main(argv: list[str]) -> int:
    if argv[:1] == ["list"]:
        print("\n".join(sorted(auth.load_users())) or "no accounts yet")
        return 0
    if len(argv) != 2 or argv[0] not in ("add", "remove"):
        print(__doc__)
        return 2
    action, name = argv
    users = auth.load_users()
    if action == "remove":
        if users.pop(name, None) is None:
            print("no such account")
            return 1
        auth.save_users(users)
        print("removed; any open session of this account stops working now")
        return 0
    if not re.fullmatch(r"[A-Za-z0-9._@-]{2,64}", name):
        print("use letters, digits and . _ @ - (2 to 64 characters)")
        return 1
    if sys.stdin.isatty():
        password = getpass.getpass("Password (12 characters or more): ")
        if password != getpass.getpass("Again: "):
            print("the two do not match")
            return 1
    else:
        password = sys.stdin.readline().rstrip("\n")
    if len(password) < 12:
        print("too short: use 12 characters or more")
        return 1
    users[name] = {"password": auth.hash_password(password)}
    auth.save_users(users)
    print("saved")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
