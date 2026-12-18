"""Safety checks for long-lived custom branches during ``hermes update``.

This module keeps Git's text interface at the boundary. The updater receives a typed
rehearsal result and decides how to present it, while this module owns the durable
machine-readable conflict report.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum
from pathlib import Path
from typing import Mapping


class ParkedBranchStrategy(str, Enum):
    """Configured handling for a parked branch with local commits."""

    SWITCH = "switch"
    UPDATE_IN_PLACE = "update_in_place"


def parse_parked_branch_strategy(config: Mapping[str, object] | object) -> ParkedBranchStrategy:
    """Parse the user config boundary, defaulting malformed values to the safe switch path."""
    if isinstance(config, Mapping) and "parked_branch_strategy" in config:
        updates = config
    else:
        updates = config.get("updates", {}) if isinstance(config, Mapping) else {}
    value = updates.get("parked_branch_strategy") if isinstance(updates, Mapping) else None
    try:
        return ParkedBranchStrategy(str(value or ParkedBranchStrategy.SWITCH.value))
    except ValueError:
        return ParkedBranchStrategy.SWITCH


@dataclass(frozen=True)
class CustomBranchMergeRehearsal:
    """Read-only result from rehearsing the merge of an update target."""

    current_branch: str
    current_sha: str
    target_ref: str
    target_sha: str
    repository: str = ""
    conflicting_paths: tuple[str, ...] = ()
    git_error: str = ""

    @property
    def has_conflicts(self) -> bool:
        return bool(self.conflicting_paths)

    @property
    def manual_merge_command(self) -> str:
        return f"git -C {shlex.quote(self.repository)} merge {shlex.quote(self.target_ref)}"


@dataclass(frozen=True)
class CustomBranchConflictReport:
    """Durable operator-facing record for a refused custom-branch merge."""

    repository: str
    current_branch: str
    current_sha: str
    target_ref: str
    target_sha: str
    conflicting_paths: tuple[str, ...]
    manual_merge_command: str
    created_at: str
    report_path: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "schema": 1,
            "kind": "custom_branch_merge_conflict",
            "created_at": self.created_at,
            "repository": self.repository,
            "current_branch": self.current_branch,
            "current_sha": self.current_sha,
            "target_ref": self.target_ref,
            "target_sha": self.target_sha,
            "conflicting_paths": list(self.conflicting_paths),
            "manual_merge_command": self.manual_merge_command,
            "report_path": self.report_path,
        }


def rehearse_custom_branch_merge(
    git_cmd: list[str], cwd: Path, *, current_branch: str, target_ref: str,
) -> CustomBranchMergeRehearsal:
    """Run Git's in-memory merge rehearsal without changing the checkout."""
    current_sha = _git_stdout(git_cmd, cwd, ["rev-parse", "HEAD"])
    target_sha = _git_stdout(git_cmd, cwd, ["rev-parse", "-q", "--verify", f"{target_ref}^{{commit}}"])
    repository = str(cwd)
    if not current_sha or not target_sha:
        return CustomBranchMergeRehearsal(
            current_branch=current_branch,
            current_sha=current_sha,
            target_ref=target_ref,
            target_sha=target_sha,
            git_error=f"Could not resolve HEAD or {target_ref}.",
            repository=repository,
        )

    result = subprocess.run(
        [*git_cmd, "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", target_ref],
        cwd=cwd,
        capture_output=True,
        text=True,
        check=False,
    )
    paths = _merge_tree_paths(result.stdout)
    error = ""
    if result.returncode not in (0, 1):
        error = (result.stderr or result.stdout or "Git merge rehearsal failed").strip()
    elif result.returncode == 1 and not paths:
        error = "Git merge rehearsal found a conflict but returned no conflicting paths."
    return CustomBranchMergeRehearsal(
        current_branch=current_branch,
        current_sha=current_sha,
        target_ref=target_ref,
        target_sha=target_sha,
        conflicting_paths=paths if result.returncode == 1 else (),
        git_error=error,
        repository=repository,
    )


def write_conflict_report(
    rehearsal: CustomBranchMergeRehearsal, *, hermes_root: Path,
) -> Path:
    """Atomically write a conflict report below the Hermes root's update logs."""
    created_at = datetime.now(UTC).isoformat()
    directory = hermes_root / "logs" / "update_conflicts"
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    suffix = rehearsal.current_sha[:12] or "unknown"
    path = directory / f"custom-branch-merge-{stamp}-{suffix}.json"
    report = CustomBranchConflictReport(
        repository=rehearsal.repository,
        current_branch=rehearsal.current_branch,
        current_sha=rehearsal.current_sha,
        target_ref=rehearsal.target_ref,
        target_sha=rehearsal.target_sha,
        conflicting_paths=rehearsal.conflicting_paths,
        manual_merge_command=rehearsal.manual_merge_command,
        created_at=created_at,
        report_path=str(path),
    )
    temporary = path.with_name(f".{path.name}.tmp")
    temporary.write_text(json.dumps(report.as_dict(), indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(temporary, path)
    return path


def _git_stdout(git_cmd: list[str], cwd: Path, args: list[str]) -> str:
    result = subprocess.run(
        [*git_cmd, *args], cwd=cwd, capture_output=True, text=True, check=False,
    )
    return (result.stdout or "").strip() if result.returncode == 0 else ""


def _merge_tree_paths(output: str) -> tuple[str, ...]:
    records = output.split("\0") if "\0" in output else output.splitlines()
    if records and re.fullmatch(r"[0-9a-fA-F]{40,64}", records[0].strip()):
        records = records[1:]
    return tuple(sorted({path for path in records if path}))
