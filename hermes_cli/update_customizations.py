"""Safety checks for long-lived custom branches during ``hermes update``.

This module keeps Git's text interface at the boundary. The updater receives a typed
rehearsal result and decides how to present it, while this module owns the durable
machine-readable JSON and agent-ready Markdown conflict reports.

``python -m hermes_cli.update_customizations`` answers the Desktop's automatic updater: is there
an update for this custom branch, and would it merge cleanly right now?
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from enum import Enum
from pathlib import Path
from typing import Mapping


_GIT_TIMEOUT_S = 120.0
# Below the Desktop's own five-minute limit, so its log says which step hung.
_FETCH_TIMEOUT_S = 240.0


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
class ConflictPathContext:
    """Attribution for one conflicting file: which local and upstream commits touched it."""

    path: str
    area: str
    local_commits: tuple[str, ...] = ()
    upstream_commits: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, object]:
        return {
            "path": self.path,
            "area": self.area,
            "local_commits": list(self.local_commits),
            "upstream_commits": list(self.upstream_commits),
        }


@dataclass(frozen=True)
class CustomBranchMergeRehearsal:
    """Read-only result from rehearsing the merge of an update target."""

    current_branch: str
    current_sha: str
    target_ref: str
    target_sha: str
    repository: str = ""
    merge_base_sha: str = ""
    conflicting_paths: tuple[str, ...] = ()
    path_contexts: tuple[ConflictPathContext, ...] = ()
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
    merge_base_sha: str = ""
    path_contexts: tuple[ConflictPathContext, ...] = ()
    report_path: str = ""
    markdown_report_path: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "schema": 2,
            "kind": "custom_branch_merge_conflict",
            "created_at": self.created_at,
            "repository": self.repository,
            "current_branch": self.current_branch,
            "current_sha": self.current_sha,
            "target_ref": self.target_ref,
            "target_sha": self.target_sha,
            "merge_base_sha": self.merge_base_sha,
            "conflicting_paths": list(self.conflicting_paths),
            "path_contexts": [ctx.as_dict() for ctx in self.path_contexts],
            "manual_merge_command": self.manual_merge_command,
            "report_path": self.report_path,
            "markdown_report_path": self.markdown_report_path,
        }


def classify_conflict_area(path: str) -> str:
    """Classify a conflicting path into a readable subsystem area for faster triage."""
    if "grokbot-avatar" in path or "agent-orb" in path or "portal-agent-avatar" in path:
        return "Grokbot Avatars"
    if path.startswith("apps/desktop/electron/"):
        return "Electron / Performance"
    if path.startswith("apps/desktop/src/app/redesign/") or "parity.css" in path or "grokball" in path:
        return "Desktop Redesign / CSS"
    if path.startswith("apps/desktop/src/"):
        return "Desktop UI"
    if path.startswith("apps/desktop/"):
        return "Desktop Build / Packaging"
    if path.startswith("hermes_cli/update") or path.startswith("scripts/my-hermes"):
        return "CLI / Custom Updater"
    if path.startswith("agent/"):
        return "Agent Core / Performance"
    return "Repository"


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

    merge_base_sha = _git_stdout(git_cmd, cwd, ["merge-base", "HEAD", target_ref])
    result = _run_git(
        git_cmd, cwd, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", target_ref])
    paths = _merge_tree_paths(result.stdout)
    error = ""
    if result.returncode not in (0, 1):
        error = (result.stderr or result.stdout or "Git merge rehearsal failed").strip()
    elif result.returncode == 1 and not paths:
        error = "Git merge rehearsal found a conflict but returned no conflicting paths."

    conflicting_paths = paths if result.returncode == 1 else ()
    contexts = (
        _collect_conflict_contexts(git_cmd, cwd, conflicting_paths, merge_base_sha, target_ref)
        if conflicting_paths
        else ()
    )
    return CustomBranchMergeRehearsal(
        current_branch=current_branch,
        current_sha=current_sha,
        target_ref=target_ref,
        target_sha=target_sha,
        merge_base_sha=merge_base_sha,
        conflicting_paths=conflicting_paths,
        path_contexts=contexts,
        git_error=error,
        repository=repository,
    )


def write_conflict_report(
    rehearsal: CustomBranchMergeRehearsal, *, hermes_root: Path,
) -> Path:
    """Atomically write JSON and Markdown conflict reports below the Hermes root's update logs."""
    created_at = datetime.now(UTC).isoformat()
    directory = hermes_root / "logs" / "update_conflicts"
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    suffix = rehearsal.current_sha[:12] or "unknown"
    json_path = directory / f"custom-branch-merge-{stamp}-{suffix}.json"
    md_path = directory / f"custom-branch-merge-{stamp}-{suffix}.md"
    report = CustomBranchConflictReport(
        repository=rehearsal.repository,
        current_branch=rehearsal.current_branch,
        current_sha=rehearsal.current_sha,
        target_ref=rehearsal.target_ref,
        target_sha=rehearsal.target_sha,
        merge_base_sha=rehearsal.merge_base_sha,
        conflicting_paths=rehearsal.conflicting_paths,
        path_contexts=rehearsal.path_contexts,
        manual_merge_command=rehearsal.manual_merge_command,
        created_at=created_at,
        report_path=str(json_path),
        markdown_report_path=str(md_path),
    )

    json_payload = json.dumps(report.as_dict(), indent=2, sort_keys=True) + "\n"
    md_payload = format_conflict_markdown(report)

    _atomic_write_text(json_path, json_payload)
    _atomic_write_text(md_path, md_payload)
    _atomic_write_text(directory / "latest-conflict.json", json_payload)
    _atomic_write_text(directory / "latest-conflict.md", md_payload)
    return json_path


def format_conflict_markdown(report: CustomBranchConflictReport) -> str:
    """Render an operator- and agent-ready Markdown conflict report."""
    repo = report.repository
    guide_path = str(Path(repo) / "MY_HERMES_BUILD.md") if repo else "MY_HERMES_BUILD.md"
    lines = [
        "# Hermes Custom-Branch Update Conflict Log",
        "",
        "Your local checkout and customizations were **NOT** modified. The in-memory merge rehearsal",
        "detected conflicts between your custom branch and upstream, so `hermes update` stopped safely.",
        "",
        "## Summary",
        f"- **Created:** `{report.created_at}`",
        f"- **Repository:** `{report.repository}`",
        f"- **Custom branch:** `{report.current_branch}` (`{report.current_sha[:12]}`)",
        f"- **Upstream target:** `{report.target_ref}` (`{report.target_sha[:12]}`)",
        f"- **Merge base:** `{report.merge_base_sha[:12] or 'unknown'}`",
        f"- **Conflicting files:** {len(report.conflicting_paths)}",
        f"- **JSON report:** `{report.report_path}`",
        f"- **Custom build guide:** `{guide_path}`",
        "",
        "## Conflicting Files",
    ]

    contexts = report.path_contexts or tuple(
        ConflictPathContext(path=p, area=classify_conflict_area(p)) for p in report.conflicting_paths
    )
    for ctx in contexts:
        lines.append(f"### `{ctx.path}` ({ctx.area})")
        if ctx.local_commits:
            lines.append("- **Your local commits:**")
            for commit in ctx.local_commits:
                lines.append(f"  - `{commit}`")
        if ctx.upstream_commits:
            lines.append("- **Upstream commits:**")
            for commit in ctx.upstream_commits:
                lines.append(f"  - `{commit}`")
        if not ctx.local_commits and not ctx.upstream_commits:
            lines.append("- Both sides modified this path since their common ancestor.")
        lines.append("")

    lines.extend([
        "## How to Resolve (with an Agent or Manually)",
        "1. Open an agent session in this repo and point it at this file plus `MY_HERMES_BUILD.md`.",
        "2. Start the merge:",
        "   ```bash",
        f"   {report.manual_merge_command}",
        "   ```",
        "3. Resolve the conflicting files while keeping your performance, redesign, and Grokbot avatar customizations.",
        "4. Complete the merge commit (`git commit`), then rebuild and re-sync your custom app:",
        "   ```bash",
        f"   {shlex.quote(str(Path(repo) / 'scripts' / 'build-my-hermes-app.sh'))} --launch",
        "   ```",
        "5. Re-run `hermes update` to verify Python deps, gateways, and app sync are up to date.",
        "   *(To cancel mid-merge at any point, run `git merge --abort`.)*",
        "",
    ])
    return "\n".join(lines)


class PreflightStatus(str, Enum):
    """What the automatic updater may do with this checkout right now."""

    CLEAN = "clean"
    CONFLICT = "conflict"
    DIRTY = "dirty"
    ERROR = "error"
    UP_TO_DATE = "up_to_date"


@dataclass(frozen=True)
class UpdatePreflight:
    """One answer for the Desktop: nothing here has changed the checkout."""

    status: PreflightStatus
    branch: str = ""
    target_sha: str = ""
    behind: int = 0
    paths: tuple[str, ...] = ()
    report_path: str = ""
    message: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "status": self.status.value,
            "branch": self.branch,
            "target_sha": self.target_sha,
            "behind": self.behind,
            "paths": list(self.paths),
            "report_path": self.report_path,
            "message": self.message,
        }


def preflight_update(
    git_cmd: list[str], cwd: Path, *, hermes_root: Path, branch: str = "main", fetch: bool = True,
) -> UpdatePreflight:
    """Fetch the latest upstream commit and say whether it can be merged unattended.

    A dirty tree is its own answer: ``hermes update`` would stash and restore that work, which is
    fine when someone asked for the update and is watching, but not in the background while an
    agent may be halfway through editing those files.
    """
    current_branch = _git_stdout(git_cmd, cwd, ["branch", "--show-current"]) or "HEAD"
    if fetch:
        fetched = _run_git(git_cmd, cwd, ["fetch", "--quiet", "origin", branch], timeout=_FETCH_TIMEOUT_S)
        if fetched.returncode != 0:
            return UpdatePreflight(
                PreflightStatus.ERROR, branch=current_branch,
                message=(fetched.stderr or "git fetch failed").strip())

    target_ref = f"origin/{branch}"
    target_sha = _git_stdout(git_cmd, cwd, ["rev-parse", "-q", "--verify", f"{target_ref}^{{commit}}"])
    behind = int(_git_stdout(git_cmd, cwd, ["rev-list", "--count", f"HEAD..{target_ref}"]) or 0)
    known = UpdatePreflight(PreflightStatus.CLEAN, branch=current_branch, target_sha=target_sha, behind=behind)
    if target_sha and behind == 0:
        return replace(known, status=PreflightStatus.UP_TO_DATE)

    rehearsal = rehearse_custom_branch_merge(git_cmd, cwd, current_branch=current_branch, target_ref=target_ref)
    if rehearsal.git_error:
        return replace(known, status=PreflightStatus.ERROR, message=rehearsal.git_error)
    if rehearsal.has_conflicts:
        report = write_conflict_report(rehearsal, hermes_root=hermes_root).with_suffix(".md")
        return replace(
            known, status=PreflightStatus.CONFLICT, paths=rehearsal.conflicting_paths, report_path=str(report))

    dirty = _git_lines(git_cmd, cwd, ["diff", "--name-only", "HEAD"])
    if dirty:
        return replace(known, status=PreflightStatus.DIRTY, paths=dirty)
    return known


def _collect_conflict_contexts(
    git_cmd: list[str],
    cwd: Path,
    paths: tuple[str, ...],
    merge_base_sha: str,
    target_ref: str,
) -> tuple[ConflictPathContext, ...]:
    contexts: list[ConflictPathContext] = []
    # Cap per-file log lookups so even huge upstream jumps stay fast.
    for path in paths[:40]:
        local_commits: tuple[str, ...] = ()
        upstream_commits: tuple[str, ...] = ()
        if merge_base_sha:
            local_commits = _git_lines(
                git_cmd, cwd, ["log", "--oneline", "-n", "5", f"{merge_base_sha}..HEAD", "--", path]
            )
            upstream_commits = _git_lines(
                git_cmd, cwd, ["log", "--oneline", "-n", "5", f"{merge_base_sha}..{target_ref}", "--", path]
            )
        contexts.append(
            ConflictPathContext(
                path=path,
                area=classify_conflict_area(path),
                local_commits=local_commits,
                upstream_commits=upstream_commits,
            )
        )
    for path in paths[40:]:
        contexts.append(ConflictPathContext(path=path, area=classify_conflict_area(path)))
    return tuple(contexts)


def _atomic_write_text(path: Path, text: str) -> None:
    temporary = path.with_name(f".{path.name}.tmp")
    temporary.write_text(text, encoding="utf-8")
    os.replace(temporary, path)


def _run_git(
    git_cmd: list[str], cwd: Path, args: list[str], *, timeout: float = _GIT_TIMEOUT_S,
) -> subprocess.CompletedProcess[str]:
    """Run git; a command that never answers comes back as a failed one, so it reaches the report."""
    command = [*git_cmd, *args]
    try:
        return subprocess.run(
            command, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
            check=False, timeout=timeout)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(command, 124, "", f"git {args[0]} did not finish within {timeout:.0f}s")


def _git_stdout(git_cmd: list[str], cwd: Path, args: list[str]) -> str:
    result = _run_git(git_cmd, cwd, args)
    return (result.stdout or "").strip() if result.returncode == 0 else ""


def _git_lines(git_cmd: list[str], cwd: Path, args: list[str]) -> tuple[str, ...]:
    out = _git_stdout(git_cmd, cwd, args)
    return tuple(line.strip() for line in out.splitlines() if line.strip())


def _merge_tree_paths(output: str) -> tuple[str, ...]:
    records = output.split("\0") if "\0" in output else output.splitlines()
    if records and re.fullmatch(r"[0-9a-fA-F]{40,64}", records[0].strip()):
        records = records[1:]
    return tuple(sorted({path for path in records if path}))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check whether an update merges cleanly into this checkout.")
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--hermes-root", type=Path, required=True)
    parser.add_argument("--git", default="git")
    parser.add_argument("--branch", default="main")
    parser.add_argument("--no-fetch", action="store_true")
    args = parser.parse_args(argv)
    result = preflight_update(
        [args.git], args.repo, hermes_root=args.hermes_root, branch=args.branch, fetch=not args.no_fetch)
    print(json.dumps(result.as_dict()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
