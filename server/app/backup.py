"""Consistent backup of the SQLite study database (safe while the server runs, WAL included).

python -m app.backup            # -> <repo>/data/backups/unstuck-YYYYmmdd-HHMMSS.db
"""

import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from .config import REPO


def backup(src: Path, dest_dir: Path) -> Path:
    if not src.is_file():
        raise FileNotFoundError(src)
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"unstuck-{datetime.now():%Y%m%d-%H%M%S}.db"
    with sqlite3.connect(src) as a, sqlite3.connect(dest) as b:
        a.backup(b)  # SQLite online backup: includes committed WAL pages, no torn copy
    return dest


def main() -> int:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "data" / "unstuck.db"
    try:
        dest = backup(src, REPO / "data" / "backups")
    except FileNotFoundError:
        print(f"No database at {src}. Has the study server run yet?")
        return 1
    print(f"Backed up {src} -> {dest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
