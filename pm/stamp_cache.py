"""Cross-launch stat-validated cache for ``Venv.expected_stamp``."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

_STAMP_CACHE_VERSION = 1


def _stamp_stat_sig(path: Path) -> list[int] | None:
    try:
        st = os.stat(path)
        return [st.st_mtime_ns, st.st_ctime_ns, st.st_size, st.st_ino]
    except FileNotFoundError:
        return None


def _json_safe_version(ver: tuple) -> list:
    return [v if isinstance(v, (int, float, str, bool)) or v is None else str(v) for v in ver]


def _stamp_cache_path(project_root: Path) -> Path:
    from pm.environments import install_state_dir

    return install_state_dir(project_root) / "cache" / "venv-stamp-cache.json"


def _managed_dir_path() -> Path | None:
    try:
        from hermes_cli import managed_scope

        return managed_scope.get_managed_dir()
    except (ImportError, OSError, RuntimeError, ValueError):
        return None


def _collect_plugin_tree_stats(base: Path, watched: list[list], *, max_depth: int = 2) -> None:
    sig = _stamp_stat_sig(base)
    watched.append([str(base), sig])
    if sig is None:
        return
    try:
        children = sorted(base.iterdir(), key=str)
    except OSError:
        return
    for child in children:
        if child.name.startswith((".", "__")):
            continue
        csig = _stamp_stat_sig(child)
        watched.append([str(child), csig])
        if csig is None or not child.is_dir():
            continue
        has_manifest = False
        for name in ("plugin.yaml", "plugin.yml", "plugin.json", "pyproject.toml"):
            p = child / name
            psig = _stamp_stat_sig(p)
            watched.append([str(p), psig])
            if psig is not None and name != "pyproject.toml":
                has_manifest = True
        if not has_manifest and max_depth > 1:
            _collect_plugin_tree_stats(child, watched, max_depth=max_depth - 1)


def _validate_watched_paths(watched: list) -> bool:
    for item in watched:
        if not isinstance(item, list) or len(item) != 2:
            return False
        try:
            if _stamp_stat_sig(Path(item[0])) != item[1]:
                return False
        except OSError:
            return False
    return True


def _validate_home_configs(home_configs: list, config_version) -> bool:
    for item in home_configs:
        if not isinstance(item, list) or len(item) != 2:
            return False
        try:
            actual_ver = _json_safe_version(config_version(Path(item[0]) / "config.yaml"))
        except FileNotFoundError:
            actual_ver = None
        except OSError:
            return False
        if actual_ver != item[1]:
            return False
    return True


def try_cached_expected_stamp(project_root: Path, sorted_extras: list[str], target: str) -> str | None:
    """Fast-path cross-launch stamp cache validating exact stat signatures of lockfiles, packaging
    files, plugin directories/manifests, and config backend versions in ~1ms."""
    if os.environ.get("HERMES_CONFIG_BACKEND", "").strip().lower() not in ("", "file"):
        return None
    try:
        from hermes_cli.config_backend import config_version
        from pm.environments import dependency_home_root
        from pm.plugins_state import _file_backend_selected
    except ImportError:
        return None
    if not _file_backend_selected():
        return None
    try:
        data = json.loads(_stamp_cache_path(project_root).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if (
        not isinstance(data, dict)
        or data.get("version") != _STAMP_CACHE_VERSION
        or data.get("project_root") != str(project_root)
        or data.get("dependency_home_root") != str(dependency_home_root())
        or data.get("extras") != sorted_extras
        or data.get("target") != target
        or data.get("python_ver") != list(sys.version_info[:2])
        or data.get("managed_dir") != str(_managed_dir_path() or "")
        or not isinstance(data.get("stamp"), str)
    ):
        return None

    watched = data.get("watched")
    home_configs = data.get("home_configs")
    if not isinstance(watched, list) or not isinstance(home_configs, list):
        return None
    if not _validate_watched_paths(watched) or not _validate_home_configs(home_configs, config_version):
        return None
    return data["stamp"]


def save_cached_expected_stamp(project_root: Path, sorted_extras: list[str], target: str, stamp: str) -> None:
    """Persist the stat-validated stamp cache only when inside ``remembering_selections()``."""
    if os.environ.get("HERMES_CONFIG_BACKEND", "").strip().lower() not in ("", "file"):
        return
    try:
        from hermes_cli.config_backend import config_version
        from pm.environments import committed_venv, dependency_home_root, runtime_facts_path
        from pm.filesystem import durable_write_bytes
        from pm.paths import lockfile_path
        from pm.plugins_state import _REMEMBER_SELECTIONS, _file_backend_selected, dependency_homes
    except ImportError:
        return
    if not _REMEMBER_SELECTIONS.get() or not _file_backend_selected():
        return

    managed_dir_path = _managed_dir_path()
    watched: list[list] = []
    home_configs: list[list] = []
    dep_root = dependency_home_root()
    for p in (
        lockfile_path(),
        project_root / "uv.lock",
        project_root / "pyproject.toml",
        project_root / "setup.py",
        project_root / "setup.cfg",
        dep_root,
        dep_root / "profiles",
        runtime_facts_path(project_root),
    ):
        watched.append([str(p), _stamp_stat_sig(p)])

    comm = committed_venv(project_root)
    if comm is not None:
        watched.append([str(comm), _stamp_stat_sig(comm)])
    if managed_dir_path is not None:
        watched.append([str(managed_dir_path), _stamp_stat_sig(managed_dir_path)])

    _collect_plugin_tree_stats(project_root / "plugins", watched, max_depth=2)
    for home in dependency_homes():
        try:
            ver = _json_safe_version(config_version(home / "config.yaml"))
        except FileNotFoundError:
            ver = None
        except OSError:
            return
        home_configs.append([str(home), ver])
        _collect_plugin_tree_stats(home / "plugins", watched, max_depth=2)

    payload = {
        "version": _STAMP_CACHE_VERSION,
        "project_root": str(project_root),
        "dependency_home_root": str(dep_root),
        "extras": sorted_extras,
        "target": target,
        "python_ver": list(sys.version_info[:2]),
        "managed_dir": str(managed_dir_path or ""),
        "watched": watched,
        "home_configs": home_configs,
        "stamp": stamp,
    }
    cache_path = _stamp_cache_path(project_root)
    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        durable_write_bytes(cache_path, json.dumps(payload).encode("utf-8"))
    except OSError:
        pass


def compute_venv_expected_stamp(
    project_root: Path,
    extras: list[str],
    *,
    plugin_dirs=None,
    uv_lock_digest,
    layout_digest,
) -> str:
    """Compute (or reuse from the stat-validated cross-launch cache) ``Venv.expected_stamp``."""
    import hashlib
    from pm.lock import Lockfile
    from pm.paths import lockfile_path
    from pm.store import current_target

    sorted_extras = sorted(extras)
    target = current_target()
    if plugin_dirs is None:
        cached = try_cached_expected_stamp(project_root, sorted_extras, target)
        if cached is not None:
            return cached

    lock = Lockfile(lockfile_path())
    python = (
        lock.version("python"),
        target,
        [artifact["sha256"] for artifact in lock.artifacts("python", target)],
    )
    h = hashlib.sha256()
    h.update(uv_lock_digest(project_root / "uv.lock"))
    h.update(layout_digest(project_root))
    h.update(",".join(sorted_extras).encode())
    h.update(json.dumps(python).encode())
    from pm.workspace import build_member_dirs, members_stamp

    h.update(members_stamp(build_member_dirs(extras) if plugin_dirs is None else plugin_dirs).encode())
    digest = h.hexdigest()
    if plugin_dirs is None:
        save_cached_expected_stamp(project_root, sorted_extras, target, digest)
    return digest
