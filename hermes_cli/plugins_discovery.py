"""Plugin discovery: directory scanning, entry-point manifests, and the enable/disable gate.

Split out of :mod:`hermes_cli.plugins`. Names that tests patch on the origin
(``get_bundled_plugins_dir``, ``_env_enabled``) are looked up lazily through it.
"""

from __future__ import annotations

import contextlib
import contextvars
import importlib.metadata
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set

from hermes_constants import get_hermes_home
from hermes_cli.config import cfg_get
from hermes_cli.plugin_capabilities import VALID_CAPABILITY_IDS
from hermes_cli.plugin_capabilities import parse_declared_capabilities as _parse_declared_capabilities
from hermes_cli.plugins_manifest import (
    PluginManifest, _detect_kind_from_source, manifest_key, _resolve_module_source,
    parse_manifest_file, portable_plugin_manifest,
)
from hermes_cli.plugin_identity import BUNDLED_OWN_DISCOVERY, is_skipped_plugin_dir, keyed_identity, plugin_listed
from hermes_cli.relay_plugin_cutover import LEGACY_RELAY_PLUGIN_KEYS, RELAY_PLUGINS_CONFIG_ENV

logger = logging.getLogger("hermes_cli.plugins")

ENTRY_POINTS_GROUP = "hermes_agent.plugins"
ENTRY_POINT_CAPABILITIES_GROUP = "hermes_agent.plugin_capabilities"

# Set while a caller reads a profile's config WITHOUT wanting that profile's plugins in this process:
# the multiplex preflight loads a PARKED profile's gateway config for the duplicate-credential guard,
# and ``load_gateway_config`` discovers plugins in the scope it runs under. Importing them runs their
# ``register()`` (threads, DB handles) for a profile the operator took out of the host (#123386).
# A contextvar, not an env flag: it must not leak to other threads or outlive the read.
_discovery_suppressed: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "hermes_plugin_discovery_suppressed", default=False)


@contextlib.contextmanager
def suppress_plugin_discovery():
    """``discover_plugins()`` is a no-op inside; the scope's manager stays undiscovered, so the
    first real consumer after the block still loads its plugins."""
    token = _discovery_suppressed.set(True)
    try:
        yield
    finally:
        _discovery_suppressed.reset(token)


def plugin_discovery_suppressed() -> bool:
    return _discovery_suppressed.get()


_platform_only_discovery: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "hermes_platform_only_plugin_discovery", default=False)
_requested_platforms: contextvars.ContextVar[frozenset[str]] = contextvars.ContextVar(
    "hermes_requested_platform_plugins", default=frozenset())


@contextlib.contextmanager
def platform_only_plugin_discovery(platforms: Optional[Iterable[str]] = None):
    """Limit ``discover_plugins()`` inside this block to configured/requested platform plugins.
    Leaves full discovery pending (``_discovered`` stays False), so later callers still load
    all remaining standalone/backend/platform plugins without re-loading already-loaded ones."""
    token = _platform_only_discovery.set(True)
    extra = frozenset(p.strip().lower() for p in (platforms or ()) if isinstance(p, str) and p.strip())
    ptoken = _requested_platforms.set(_requested_platforms.get() | extra)
    try:
        yield
    finally:
        _requested_platforms.reset(ptoken)
        _platform_only_discovery.reset(token)


def is_platform_only_discovery() -> bool:
    return _platform_only_discovery.get()


def requested_platform_plugins() -> frozenset[str]:
    return _requested_platforms.get()


def _normalize_platform_aliases(manifest: PluginManifest) -> frozenset[str]:
    names: set[str] = set()
    for raw in (manifest.name, manifest.key, Path(manifest.path).name if manifest.path else ""):
        if not raw:
            continue
        low = raw.strip().lower()
        names.add(low)
        if "/" in low:
            low = low.rsplit("/", 1)[-1]
            names.add(low)
        if low.endswith("-platform"):
            low = low[: -len("-platform")]
            names.add(low)
        names.add(low.replace("_", "-"))
        names.add(low.replace("-", "_"))
    return frozenset(names)


def _manifest_env_names(manifest: PluginManifest) -> frozenset[str]:
    out: set[str] = set()
    for items in (manifest.requires_env, manifest.optional_env):
        for entry in items or ():
            if isinstance(entry, str) and entry.strip():
                out.add(entry.strip())
            elif isinstance(entry, dict):
                name = entry.get("name")
                if isinstance(name, str) and name.strip():
                    out.add(name.strip())
    return frozenset(out)


def _add_dict_keys(target: set[str], mapping: object) -> None:
    if not isinstance(mapping, dict):
        return
    for key in mapping:
        if isinstance(key, str) and key:
            low = key.strip().lower()
            target.add(low)
            if ":" in low:
                target.add(low.rsplit(":", 1)[-1])


def collect_active_platform_hints() -> tuple[frozenset[str], frozenset[str]]:
    """Collect active platform names and non-empty env keys for the current profile home
    without importing any platform plugin modules."""
    import json
    import os

    home = get_hermes_home()
    active_keys: set[str] = set()
    env_keys: set[str] = {k for k, v in os.environ.items() if v}

    try:
        from hermes_cli.config_backend import read_config_doc_readonly
        cfg = read_config_doc_readonly(home / "config.yaml")
        if isinstance(cfg, dict):
            _add_dict_keys(active_keys, cfg)
            _add_dict_keys(active_keys, cfg.get("platforms"))
            gw = cfg.get("gateway")
            if isinstance(gw, dict):
                _add_dict_keys(active_keys, gw)
                _add_dict_keys(active_keys, gw.get("platforms"))
    except (OSError, ValueError, RuntimeError):
        pass

    for filename in ("gateway.json", "gateway_state.json"):
        try:
            data = json.loads((home / filename).read_text(encoding="utf-8-sig"))
            if isinstance(data, dict):
                _add_dict_keys(active_keys, data.get("platforms"))
        except (OSError, ValueError):
            pass

    try:
        from hermes_cli.env_loader import _dotenv_assignments
        for key, val in _dotenv_assignments(home / ".env"):
            if val:
                env_keys.add(key)
    except (ImportError, OSError, ValueError):
        pass

    return frozenset(active_keys), frozenset(env_keys)


def _manifest_req_env_names(manifest: PluginManifest) -> frozenset[str]:
    out: set[str] = set()
    for entry in manifest.requires_env or ():
        if isinstance(entry, str) and entry.strip():
            out.add(entry.strip())
        elif isinstance(entry, dict):
            name = entry.get("name")
            if isinstance(name, str) and name.strip():
                out.add(name.strip())
    return frozenset(out)


def should_load_platform_candidate(
    manifest: PluginManifest,
    *,
    requested: frozenset[str],
    active_keys: frozenset[str],
    env_keys: frozenset[str],
) -> bool:
    """True when *manifest* is worth importing during fast platform-only discovery."""
    if manifest.kind != "platform":
        return True
    declared_env = _manifest_env_names(manifest)
    req_env = _manifest_req_env_names(manifest)
    # Non-bundled platform plugins without declared required env vars (e.g. mobile push connector
    # that registers a platform name different from its plugin name) always load.
    if manifest.source != "bundled" and not req_env:
        return True
    if not declared_env:
        return True
    aliases = _normalize_platform_aliases(manifest)
    return bool((aliases & requested) or (aliases & active_keys) or (declared_env & env_keys))


def _select_entry_point_group(entry_points: Any, group: str) -> list:
    """Return one metadata entry-point group across supported Python APIs."""
    if hasattr(entry_points, "select"):
        return list(entry_points.select(group=group))
    if isinstance(entry_points, dict):
        return list(entry_points.get(group, []))
    return [ep for ep in entry_points if ep.group == group]


def discover_entrypoint_manifests() -> list[PluginManifest]:
    """Return metadata-only manifests for installed entry-point plugins. Kind comes from an import-free source
    scan (memory/model providers route to their own discovery). Capabilities come from the companion
    ``hermes_agent.plugin_capabilities`` group (``<plugin-id>.<capability-id>`` entries pointing at the same
    object), so consent works without importing plugin code. Failures are isolated per entry point."""
    manifests: list[PluginManifest] = []
    try:
        eps = importlib.metadata.entry_points()
        group_eps = _select_entry_point_group(eps, ENTRY_POINTS_GROUP)
        capability_eps = _select_entry_point_group(eps, ENTRY_POINT_CAPABILITIES_GROUP)
    except Exception as exc:
        logger.debug("Entry-point scan failed: %s", exc)
        return manifests
    for ep in group_eps:
        try:
            declared = {d.name for d in capability_eps if d.value == ep.value}
            capabilities = [c for c in VALID_CAPABILITY_IDS if f"{ep.name}.{c}" in declared]
            dist = getattr(ep, "dist", None)
            metadata = getattr(dist, "metadata", None)
            manifests.append(PluginManifest(
                name=ep.name, version=str(getattr(dist, "version", "") or ""),
                description=str(metadata.get("Summary", "") or "") if metadata is not None else "",
                source="entrypoint", path=ep.value, key=ep.name,
                kind=_classify_entrypoint_value_kind(ep.value),
                capabilities=_parse_declared_capabilities(capabilities, ep.name),
            ))
        except Exception as exc:
            logger.debug("Entry-point manifest for %r skipped: %s", getattr(ep, "name", "?"), exc)
    return manifests


def _classify_entrypoint_value_kind(value: str) -> str:
    """Classify an entry-point target by import-free source scan (unresolvable -> standalone)."""
    try:
        module_name = str(value).split(":", 1)[0].strip()
        return (_detect_kind_from_source(_resolve_module_source(module_name)) if module_name else None) or "standalone"
    except Exception:
        return "standalone"


def _get_disabled_plugins() -> set:
    """Read ``plugins.disabled`` — a deny-list that wins over ``plugins.enabled``."""
    try:
        from hermes_cli.config import load_config
        disabled = cfg_get(load_config(), "plugins", "disabled", default=[])
        return set(disabled) if isinstance(disabled, list) else set()
    except Exception:
        return set()


def _get_enabled_plugins() -> Optional[set]:
    """Read the ``plugins.enabled`` allow-list (plugins are opt-in). ``None`` = key missing/malformed ("nothing
    enabled yet"; the first ``migrate_config`` run grandfathers installed user plugins); ``set()`` = explicitly
    empty; else the allow-list."""
    try:
        from hermes_cli.config import load_config
        enabled = cfg_get(load_config(), "plugins", "enabled")
        return set(enabled) if isinstance(enabled, list) else None
    except Exception:
        return None


def plugin_tree_signature() -> tuple:
    """What decides which platform plugins the bound home loads: every user platform manifest
    (added, removed, replaced, edited) and the ``plugins.enabled`` / ``plugins.disabled`` lists.
    Stat-cheap, so a long-lived process compares it instead of loading its plugins again."""
    from hermes_cli.config import platform_manifest_stamp
    enabled = _get_enabled_plugins()
    return (platform_manifest_stamp(), None if enabled is None else frozenset(enabled),
            frozenset(_get_disabled_plugins()))


def scan_directory(
    path: Path, source: str, *, skip_names: Optional[set[str]] = None, prefix: str = "", depth: int = 0
) -> list[PluginManifest]:
    """Read manifests under *path*: flat ``<root>/<name>/plugin.yaml`` (key ``name``) or category
    ``<root>/<cat>/<name>/plugin.yaml`` (key ``cat/name``; a manifest-less directory recurses one level, depth
    capped at two). *skip_names* ignores top-level names; portable ``plugin.json`` packages are accepted
    alongside YAML manifests."""
    manifests: list[PluginManifest] = []
    if not path.is_dir():
        return manifests
    try:
        children = sorted(path.iterdir())
    except OSError as exc:
        logger.warning("Skipping unreadable plugin directory %s: %s", path, exc)
        return manifests
    for child in children:
        if is_skipped_plugin_dir(child.name):
            logger.debug("Skipping %s (dunder or foreign-harness manifest dir)", child)
            continue
        # pathlib.Path.is_dir() swallows OSError, but injected Path-likes
        # and test doubles can still raise. Fail closed per child.
        try:
            if not child.is_dir() or (depth == 0 and skip_names and child.name in skip_names):
                continue
            manifest_file = next((f for f in (child / "plugin.yaml", child / "plugin.yml") if f.exists()), None)
            portable_file = child / "plugin.json"
            has_portable = portable_file.exists() or portable_file.is_symlink()
        except OSError as exc:
            # stat() raises (not "False") on an unsearchable directory — Windows ACLs (WinError 5) or a
            # mode-000 dir; one such plugin must not abort discovery for every other plugin (#111804).
            logger.warning("Skipping unreadable plugin directory %s: %s", child, exc)
            continue
        if manifest_file is not None:
            manifest = parse_manifest_file(manifest_file, child, source, prefix)
            if manifest is not None:
                manifests.append(manifest)
        elif has_portable:
            try:
                manifests.append(portable_plugin_manifest(child, source, prefix))
            except Exception as exc:
                logger.warning("Failed to parse %s: %s", portable_file, exc)
        elif depth >= 1:
            logger.debug("Skipping %s (no plugin.yaml, depth cap reached)", child)
        else:
            sub_prefix = f"{prefix}/{child.name}" if prefix else child.name
            manifests.extend(scan_directory(child, source, prefix=sub_prefix, depth=depth + 1))
    return manifests


def collect_directory_manifests(user_home: Optional[Path] = None) -> list[PluginManifest]:
    """Read directory manifests in full-discovery order (bundled top-level, bundled/platforms, user, opt-in
    project) without loading or mutating anything, so startup probes share the exact precedence/containment
    rules of the real discovery sweep. *user_home* (default: the active home) holds the user plugins."""
    from hermes_cli import plugins as _origin  # patched names resolve through the origin
    manifests: list[PluginManifest] = []

    def _scan(label: str, directory: Path, source: str, skip_names: Optional[set[str]] = None) -> None:
        found = scan_directory(directory, source, skip_names=skip_names)
        logger.debug("  %s: %d manifest(s)", label, len(found))
        manifests.extend(found)

    # Excluded bundled top-level categories have their own discovery. ``platforms/`` is an ordinary category
    # dir: the recursion keys its adapters ``platforms/<dir>`` like every other category (``web/firecrawl``),
    # which is the key `hermes plugins enable/disable` and the dashboard write (#27548); the manifest name
    # (``photon-platform``) stays an accepted alias through ``gate_manifest``.
    repo_plugins = _origin.get_bundled_plugins_dir()
    logger.debug("Scanning bundled plugins: %s", repo_plugins)
    _scan("bundled (top-level)", repo_plugins, "bundled", set(BUNDLED_OWN_DISCOVERY))
    user_dir = (user_home or get_hermes_home()) / "plugins"
    logger.debug("Scanning user plugins: %s", user_dir)
    _scan("user", user_dir, "user")
    if _origin._env_enabled("HERMES_ENABLE_PROJECT_PLUGINS"):
        project_dir = Path.cwd() / ".hermes" / "plugins"
        logger.debug("Scanning project plugins: %s", project_dir)
        _scan("project", project_dir, "project")
    else:
        logger.debug("Project plugins disabled (set HERMES_ENABLE_PROJECT_PLUGINS=1 to enable)")
    return manifests


def resolve_manifest_winners(manifests: list[PluginManifest]) -> dict[str, PluginManifest]:
    """Later sources win on key collision (project > user > bundled): a same-named copy under
    ``~/.hermes/plugins/<name>`` is the documented way to override a bundled plugin, and is logged. A flat
    user/project manifest that claims a bundled key from a *differently named* directory is an impostor, not
    an override (``impostor_dir/plugin.yaml`` with ``name: kanban``): it is skipped with a warning so
    ``hermes plugins enable kanban`` never activates unrelated code under the bundled name."""
    winners: dict[str, PluginManifest] = {}
    for manifest in manifests:
        key = manifest_key(manifest)
        shadowed = winners.get(key)
        if shadowed is not None and shadowed.source == "bundled" and manifest.source in {"user", "project"}:
            own_dir = Path(manifest.path).name if manifest.path else ""
            bundled_dir = Path(shadowed.path).name if shadowed.path else ""
            if own_dir and bundled_dir and own_dir != bundled_dir:
                logger.warning(
                    "Ignoring %s plugin at %s: its manifest name '%s' is a bundled plugin's key but the "
                    "directory is named '%s'; rename the directory to '%s' to override the bundled plugin",
                    manifest.source, manifest.path, key, own_dir, bundled_dir,
                )
                continue
            logger.info("Plugin '%s' at %s (%s) shadows the bundled copy at %s", key, manifest.path,
                        manifest.source, shadowed.path)
        winners[key] = manifest
    return winners


def shadowed_bundled_manifests(
    manifests: list[PluginManifest], winners: Optional[dict[str, PluginManifest]] = None,
) -> dict[str, tuple[PluginManifest, PluginManifest]]:
    """``{key: (winning user/project copy, bundled copy it overrides)}``; *winners* defaults to
    :func:`resolve_manifest_winners` of *manifests*."""
    bundled: dict[str, PluginManifest] = {}
    for manifest in manifests:
        if manifest.source == "bundled":
            bundled.setdefault(manifest_key(manifest), manifest)
    resolved = resolve_manifest_winners(manifests) if winners is None else winners
    return {key: (winner, bundled[key]) for key, winner in resolved.items()
            if winner.source in {"user", "project"} and key in bundled}


@dataclass(frozen=True)
class ManifestGate:
    """Routing verdict for one winning manifest (see :func:`gate_manifest`)."""

    action: str  # "load" (dependency-ordered pass) | "placeholder" | "load_now" | "defer"
    enabled: bool = False
    error: Optional[str] = None
    log: Optional[tuple] = None  # (level, message, *args)


IN_BOTH_LISTS = "listed in both plugins.enabled and plugins.disabled — disabled wins"


def plugins_in_both_lists() -> list[str]:
    """Keys of the plugins the loader skips because both lists name them, by the loader's own
    config read and name matching (path key, bare leaf, manifest name)."""
    winners = resolve_manifest_winners(collect_directory_manifests())
    disabled, enabled = _get_disabled_plugins(), _get_enabled_plugins()
    return [key for key, manifest in winners.items()
            if gate_manifest(manifest, disabled, enabled, frozenset(winners)).error == IN_BOTH_LISTS]


def gate_manifest(
    manifest: PluginManifest, disabled: set[str], enabled: Optional[set[str]], keys=frozenset(),
) -> ManifestGate:
    """Decide how one winning manifest is handled. Gate order matters: legacy relay refusal, explicit disable,
    category-owned kinds (exclusive / model-provider), bundled auto-loads (backend now, platform deferred),
    then ``plugins.enabled`` opt-in (path-derived key or legacy bare name). *keys* are every winner's registry
    key: a list entry that is another winner's exact key never names this one by its manifest name."""
    lookup_key = manifest_key(manifest)
    # Key, manifest name and a left-core plugin's bundled keys: the one rule every list reader shares.
    names = keyed_identity(lookup_key, manifest.name, keys)

    def _placeholder(error: Optional[str], level: int, message: str, *args, enabled: bool = False) -> ManifestGate:
        return ManifestGate("placeholder", enabled=enabled, error=error, log=(level, message, lookup_key, *args))

    # Relay lifecycle is core-owned; an old plugin copy would compete for its registries.
    if names & LEGACY_RELAY_PLUGIN_KEYS:
        error = (
            "removed — Relay lifecycle is owned by Hermes core; configure a standard user or system Relay "
            f"plugins.toml, or use {RELAY_PLUGINS_CONFIG_ENV} for an explicit user-file override"
        )
        return _placeholder(error, logging.WARNING, "Refusing to load removed Hermes Relay plugin '%s'; %s", error)
    if plugin_listed(names, disabled):
        if plugin_listed(names, enabled):
            # Contradictory config (#131980): the disable wins, but a silent DEBUG skip hides the
            # conflict — the plugin "loads nowhere" while plugins.enabled still lists it. Fail loud.
            return _placeholder(
                IN_BOTH_LISTS,
                logging.WARNING,
                "Plugin '%s' is listed in both plugins.enabled and plugins.disabled; the disable "
                "wins and it will not load — remove it from one of the two lists",
            )
        return _placeholder("disabled via config", logging.DEBUG, "Skipping disabled plugin '%s'")
    # Exclusive plugins (memory providers) have their own activation path; record only.
    if manifest.kind == "exclusive":
        return _placeholder(
            "exclusive plugin — activate via <category>.provider config", logging.DEBUG,
            "Skipping '%s' (exclusive, handled by category discovery)",
        )
    # Model providers load via providers/__init__.py; a second import here would create two ProviderProfile
    # instances and break the bundled-vs-user "last writer wins" override.
    if manifest.kind == "model-provider":
        return _placeholder(
            None, logging.DEBUG, "Skipping '%s' (model-provider, handled by providers/ discovery)", enabled=True)
    if manifest.source == "bundled":
        # Bundled backends auto-load; selection among them is ``<category>.provider`` config.
        if manifest.kind == "backend":
            return ManifestGate("load_now")
        # Bundled platforms register LAZILY: eagerly importing ~20 heavy SDKs added seconds to every `hermes`
        # invocation. A deferred loader keeps every platform available on first use.
        if manifest.kind == "platform":
            return ManifestGate("defer")
    if not plugin_listed(names, enabled):
        return _placeholder(
            f"not enabled in config (run `hermes plugins enable {lookup_key}` to activate)", logging.DEBUG,
            "Skipping '%s' (not in plugins.enabled)",
        )
    if manifest.source != "bundled":
        # The catalog kill list is enforced at install; a plugin recalled AFTER it was installed must not keep
        # loading. Offline check (in-tree list + cached live copy), honours an explicit install-time bypass.
        from hermes_cli.plugins_cmd_catalog import installed_plugin_removal
        removed = installed_plugin_removal(manifest.name, manifest.path)
        if removed is not None:
            error = f"removed from the Hermes plugin catalog: {removed.reason or 'no reason recorded'}"
            return _placeholder(error, logging.WARNING, "Refusing to load plugin '%s' — %s; run `hermes plugins remove`",
                                error)
    return ManifestGate("load")
