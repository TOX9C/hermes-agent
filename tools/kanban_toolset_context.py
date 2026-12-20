"""Explicit Kanban selection during one model-schema build.

The registry's ordinary availability cache is profile-wide, while a gateway
can build schemas for several platforms in the same profile concurrently.
Carry only the explicit selection through a ContextVar, never process env.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Generator, Iterable, Optional

_requested: ContextVar[Optional[bool]] = ContextVar("kanban_toolset_requested", default=None)


def kanban_toolset_requested() -> Optional[bool]:
    """None outside schema assembly; otherwise whether Kanban was named explicitly."""
    return _requested.get()


@contextmanager
def scoped_kanban_toolset_selection(toolsets: Optional[Iterable[str]]) -> Generator[None, None, None]:
    """An all/default selection is not explicit workflow opt-in."""
    token = _requested.set("kanban" in (toolsets or ()))
    try:
        yield
    finally:
        _requested.reset(token)


def profile_has_kanban_toolset() -> bool:
    """True when the active profile or scoped schema selection enables the ``kanban`` toolset.

    Kept in this lightweight module (zero ``tools.kanban_tools`` / ``hermes_cli.goals``
    imports) so offer-time skill discovery (``/api/skills``) checks the cached profile
    config in <1 ms instead of importing the full agent/goals stack (~1.5 s).
    """
    requested = kanban_toolset_requested()
    if requested:
        return True
    try:
        from hermes_cli.config_backend import read_config_doc_readonly  # health: allow PLC0415 -- avoid config_backend import cycle during early toolset-context load
        from hermes_constants import get_hermes_home  # health: allow PLC0415 -- lightweight contextvar module; defer path imports until offer-time check

        config = read_config_doc_readonly(get_hermes_home() / "config.yaml")
        if not isinstance(config, dict):
            return False
        if "kanban" in (config.get("toolsets") or []):
            return True
        if requested is not None:
            # Never borrow another platform's opt-in during schema assembly.
            return False
        platforms = config.get("platform_toolsets") or {}
        if not isinstance(platforms, dict):
            return False
        # ``kanban`` is in ``_DEFAULT_OFF_TOOLSETS`` and is never included in any
        # preset/bundle expansion; a saved opt-in always names ``"kanban"`` directly.
        return any(
            isinstance(names, list) and "kanban" in names
            for names in platforms.values()
        )
    except Exception:  # health: allow BLE001 -- fail-closed offer-time skill filter; never breaks skills/status
        return False
