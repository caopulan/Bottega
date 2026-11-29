#!/usr/bin/env python3
"""Copy a live T3 profile through SQLite's online backup API."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile

PROVIDER_TOOLS = ("antigravity-acp", "kimi-code")


def publish_if_missing(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(dir=path.parent) as pending:
        pending.write(contents)
        pending.flush()
        try:
            os.link(pending.name, path)
        except FileExistsError:
            pass


def stage_provider_tools(source_root, target_root, final_root):
    for provider in PROVIDER_TOOLS:
        source = source_root / "tools" / provider
        target = target_root / "tools" / provider
        if not source.is_dir() or target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with tempfile.TemporaryDirectory(prefix=".provider-copy-", dir=target.parent) as temporary:
            staging = Path(temporary) / provider
            shutil.copytree(source, staging, symlinks=True)
            for link in staging.rglob("*"):
                if not link.is_symlink():
                    continue
                original = Path(os.readlink(link))
                if original.is_absolute() and source in original.parents:
                    relative = original.relative_to(source)
                    link.unlink()
                    link.symlink_to(os.path.relpath(staging / relative, link.parent))
            if not target.exists():
                os.rename(staging, target)

    if not (target_root / "tools/kimi-code").is_dir():
        return
    registry_path = Path("caches/acp-registry")
    source_registry = source_root / registry_path
    target_registry = target_root / registry_path
    index = source_registry / "registry.json"
    if index.is_file() and not (target_registry / index.name).exists():
        publish_if_missing(target_registry / index.name, index.read_bytes())
    for receipt in (source_registry / "package-installs").glob("kimi-code-*.json"):
        output = target_registry / "package-installs" / receipt.name
        if output.exists():
            continue
        record = json.loads(receipt.read_text())
        if record.get("agentId") != "kimi-code":
            continue
        for field in ("binDirectory", "executablePath", "packageRoot"):
            path = Path(record[field])
            if (source_root / "tools/kimi-code") not in path.parents:
                break
            relative = path.relative_to(source_root)
            if not (target_root / relative).exists():
                break
            record[field] = str(final_root / relative)
        else:
            publish_if_missing(output, (json.dumps(record) + "\n").encode("utf8"))

    settings_path = source_root / "userdata/settings.json"
    if not settings_path.is_file():
        return
    settings = json.loads(settings_path.read_text())
    for instance_id, instance in settings.get("providerInstances", {}).items():
        if (instance.get("driver") != "acpRegistry"
                or instance.get("config", {}).get("agentId") != "kimi-code"):
            continue
        instance_hash = hashlib.sha256(json.dumps(instance_id).encode("utf8")).hexdigest()
        name = f"acp-auth-{instance_hash}.json"
        confirmation = source_root / "caches" / name
        if not confirmation.is_file():
            continue
        value = json.loads(confirmation.read_text())
        if (isinstance(value.get("binding"), str)
                and isinstance(value.get("authenticated"), bool)):
            # The ACP driver checks the original binding against the new environment.
            contents = {key: value[key] for key in ("binding", "authenticated")}
            publish_if_missing(target_root / "caches" / name, json.dumps(contents).encode("utf8"))


parser = argparse.ArgumentParser()
parser.add_argument("--source", type=Path, default=Path.home() / ".t3")
parser.add_argument("--destination", type=Path, default=Path.home() / ".t3-chunqiu")
parser.add_argument("--providers-only", action="store_true", help="Fill missing local provider tools without updating the database")
parser.add_argument("--showai-cli", type=Path)
parser.add_argument("--showai-node", type=Path)
parser.add_argument("--showai-home", type=Path)
args = parser.parse_args()
source_root = args.source.expanduser().resolve()
source = source_root / "userdata"
destination = args.destination.expanduser().resolve()
database = source / "statev2.sqlite"

if args.providers_only:
    if not source.is_dir() or not (destination / "userdata").is_dir() or source_root == destination:
        parser.error("Provider repair requires two different, existing T3 profiles")
    stage_provider_tools(source_root, destination, destination)
    print(json.dumps({"destination": str(destination), "providerToolsChecked": list(PROVIDER_TOOLS)}))
    raise SystemExit(0)

if not database.is_file():
    parser.error(f"Database does not exist: {database}")
if destination.exists():
    parser.error(f"Destination already exists: {destination}")
if args.showai_cli and (not args.showai_cli.is_file() or not args.showai_node or not args.showai_node.is_file()):
    parser.error("Supply a local ShowAI CLI and Node executable together")

destination.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix=".t3-chunqiu-migration-", dir=destination.parent) as temporary:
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
    stage_provider_tools(source_root, stage, destination)
    os.rename(stage, destination)
print(json.dumps({"destination": str(destination), "counts": counts, "pausedSchedules": disabled_schedules}))
