"""Cross-launch stat-validated JSON cache for platform plugin manifests.

``hermes_cli.config._inject_platform_plugin_env_vars`` scans all bundled
``plugins/platforms/*/plugin.yaml`` (21 files) and user ``plugins/*/plugin.yaml``
manifests on every CLI import. Parsing 28 YAML files via ruamel takes ~80 ms per
launch even though the manifests rarely change. Caching the parsed dicts keyed
by each file's ``(path, require_kind, mtime_ns, size, ino)`` reduces that to
stat checks + one small JSON read (~0.5 ms) while immediately invalidating on
any add, remove, edit, or replacement.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any, Callable, Iterator

logger = logging.getLogger(__name__)
_CACHE_VERSION = 1


def _cache_path(home: Path, source: str, project_root: Path) -> Path | None:
    if source == "bundled":
        from pm.environments import install_state_dir  # health: allow PLC0415 -- only needed on cache read/write

        return install_state_dir(project_root) / "cache" / "bundled-platform-manifests.json"
    if source == "user":
        cache_dir = home / "cache"
        # Only cache under homes that already maintain a cache/ directory so
        # ephemeral test tmp_path homes are never unexpectedly populated.
        return cache_dir / "user-platform-manifests.json" if cache_dir.is_dir() else None
    return None


def _build_signature(entries: list[tuple[str, Path | None, bool, Any]]) -> list[list[Any]] | None:
    sig: list[list[Any]] = []
    for dir_name, manifest_path, require_kind, st in entries:
        if manifest_path is None or st is None:
            return None
        try:
            sig.append([
                dir_name,
                str(manifest_path),
                bool(require_kind),
                st.st_mtime_ns,
                st.st_size,
                st.st_ino,
            ])
        except AttributeError:
            return None
    return sig


def _load_cached(
    entries: list[tuple[str, Path | None, bool, Any]],
    *,
    home: Path,
    source: str,
    project_root: Path,
) -> list[tuple[str, dict[str, Any]]] | None:
    sig = _build_signature(entries)
    if sig is None:
        return None
    path = _cache_path(home, source, project_root)
    if path is None:
        return None
    try:
        with open(path, encoding="utf-8-sig") as fh:
            payload = json.load(fh)
    except (OSError, ValueError):
        return None
    if not isinstance(payload, dict) or payload.get("v") != _CACHE_VERSION or payload.get("sig") != sig:
        return None
    raw_items = payload.get("items")
    if not isinstance(raw_items, list):
        return None
    items: list[tuple[str, dict[str, Any]]] = []
    for entry in raw_items:
        if not isinstance(entry, list) or len(entry) != 2:
            return None
        name, manifest = entry
        if not isinstance(name, str) or not isinstance(manifest, dict):
            return None
        items.append((name, manifest))
    return items


def _save_cached(
    entries: list[tuple[str, Path | None, bool, Any]],
    items: list[tuple[str, dict[str, Any]]],
    *,
    home: Path,
    source: str,
    project_root: Path,
) -> None:
    sig = _build_signature(entries)
    if sig is None:
        return
    path = _cache_path(home, source, project_root)
    if path is None:
        return
    try:
        serialized = json.dumps(
            {"v": _CACHE_VERSION, "sig": sig, "items": [[name, manifest] for name, manifest in items]},
            separators=(",", ":"),
        )
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
        tmp.write_text(serialized, encoding="utf-8")
        os.replace(tmp, path)
    except (OSError, TypeError, ValueError):
        return


def iter_platform_manifests_cached(
    entries: list[tuple[str, Path | None, bool, Any]],
    *,
    home: Path,
    source: str,
    project_root: Path,
    strict: bool,
    skipped: list | None,
    load_yaml: Callable[[Any], Any],
    allow_cache: bool,
) -> Iterator[tuple[str, dict[str, Any]]]:
    """Yield ``(dir_name, manifest)`` using the cross-launch stat cache when valid."""
    use_cache = allow_cache and source in ("bundled", "user")
    if use_cache:
        cached = _load_cached(entries, home=home, source=source, project_root=project_root)
        if cached is not None:
            yield from cached
            return
    parsed: list[tuple[str, dict[str, Any]]] = []
    had_skip = False
    for dir_name, manifest_path, require_kind, st in entries:
        if manifest_path is None:
            had_skip = True
            logger.warning("Skipping unreadable plugin directory %s: %s", dir_name, st)
            if skipped is not None:
                skipped.append(dir_name)
            continue
        try:
            with open(manifest_path, "r", encoding="utf-8-sig") as f:
                manifest = load_yaml(f) or {}
        except OSError as exc:
            if strict and not require_kind:
                raise
            had_skip = True
            logger.warning("Skipping unreadable plugin manifest %s: %s", manifest_path, exc)
            if skipped is not None:
                skipped.append(str(manifest_path))
            continue
        except Exception:  # health: allow BLE001 -- malformed plugin.yaml never breaks CLI import
            had_skip = True
            if skipped is not None:
                skipped.append(str(manifest_path))
            continue
        if not isinstance(manifest, dict) or (require_kind and manifest.get("kind") != "platform"):
            continue
        parsed.append((dir_name, manifest))
        yield dir_name, manifest
    if use_cache and not had_skip:
        _save_cached(entries, parsed, home=home, source=source, project_root=project_root)
