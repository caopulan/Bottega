#!/usr/bin/env python3
"""Copy a live T3 profile through SQLite's online backup API."""

import argparse
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("--source", type=Path, default=Path.home() / ".t3")
parser.add_argument("--destination", type=Path, default=Path.home() / ".t3-showai")
parser.add_argument("--showai-cli", type=Path)
parser.add_argument("--showai-node", type=Path)
parser.add_argument("--showai-home", type=Path)
args = parser.parse_args()
source = args.source.expanduser().resolve() / "userdata"
destination = args.destination.expanduser().resolve()
database = source / "statev2.sqlite"

if not database.is_file():
    parser.error(f"Database does not exist: {database}")
if destination.exists():
    parser.error(f"Destination already exists: {destination}")
if args.showai_cli and (not args.showai_cli.is_file() or not args.showai_node or not args.showai_node.is_file()):
    parser.error("Supply a local ShowAI CLI and Node executable together")

destination.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix=".t3-showai-migration-", dir=destination.parent) as temporary:
    stage = Path(temporary) / "profile"
    userdata = stage / "userdata"
    userdata.mkdir(parents=True, mode=0o700)
    stage.chmod(0o700)
    with sqlite3.connect(f"{database.as_uri()}?mode=ro", uri=True) as live:
        with sqlite3.connect(userdata / database.name) as copied:
            live.backup(copied)
            if copied.execute("pragma quick_check").fetchone()[0] != "ok":
                raise RuntimeError("The copied database did not pass SQLite validation")
            tables = {row[0] for row in copied.execute("select name from sqlite_master where type='table'")}
            disabled_schedules = 0
            if "scheduled_tasks" in tables:
                disabled_schedules = copied.execute("UPDATE scheduled_tasks SET enabled = 0 WHERE enabled = 1").rowcount
            # A new installation mints its own device credentials.
            for table in ("auth_sessions", "auth_pairing_links", "auth_connect_devices"):
                if table in tables:
                    copied.execute(f"DELETE FROM {table}")
            counts = {
                table: copied.execute(f"select count(*) from {table}").fetchone()[0]
                for table in (
                    "projection_projects",
                    "orchestration_v2_projection_threads",
                    "orchestration_v2_projection_messages",
                )
                if table in tables
            }
    for name in (
        "attachments", "providers", "themes", "secrets", "environment-id",
        "keybindings.json", "keybindings-migrations", "settings.json",
        "client-settings.json", "desktop-settings.json",
    ):
        item = source / name
        if item.is_dir():
            shutil.copytree(item, userdata / name, ignore=shutil.ignore_patterns("cloud-link-*"))
        elif item.is_file():
            shutil.copy2(item, userdata / name)
    manifest = userdata / "settings.json"
    settings = json.loads(manifest.read_text()) if manifest.exists() else {}
    settings["enableProviderUpdateChecks"] = False
    manifest.write_text(json.dumps(settings, ensure_ascii=False, indent=2) + "\n")
    manifest.chmod(0o600)
    if args.showai_cli:
        bridge = userdata / "showai-local.json"
        bridge.write_text(json.dumps({
            "node": str(args.showai_node.resolve()),
            "cli": str(args.showai_cli.resolve()),
            **({"home": str(args.showai_home.resolve())} if args.showai_home else {}),
        }) + "\n")
        bridge.chmod(0o600)
    os.rename(stage, destination)
print(json.dumps({"destination": str(destination), "counts": counts, "pausedSchedules": disabled_schedules}))
