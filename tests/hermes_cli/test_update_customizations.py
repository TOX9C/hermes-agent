"""Behaviour contracts for custom-branch merge rehearsal during updates."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from hermes_cli import update_cmd, update_customizations
from hermes_cli.update_customizations import (
    ParkedBranchStrategy,
    PreflightStatus,
    main,
    parse_parked_branch_strategy,
    preflight_update,
    rehearse_custom_branch_merge,
)


GIT = ["git"]
pytestmark = pytest.mark.live_system_guard_bypass


def _git(cwd: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(GIT + list(args), cwd=cwd, capture_output=True, text=True, check=check)


@pytest.fixture()
def custom_branch_repo(tmp_path: Path) -> Path:
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q", "-b", "main")
    _git(repo, "config", "user.email", "test@example.com")
    _git(repo, "config", "user.name", "Test")
    (repo / "shared.txt").write_text("base\n", encoding="utf-8")
    _git(repo, "add", "shared.txt")
    _git(repo, "commit", "-qm", "base")
    _git(repo, "checkout", "-qb", "custom")
    (repo / "custom.txt").write_text("personal patch\n", encoding="utf-8")
    _git(repo, "add", "custom.txt")
    _git(repo, "commit", "-qm", "personal patch")
    _git(repo, "checkout", "-q", "main")
    (repo / "shared.txt").write_text("upstream\n", encoding="utf-8")
    _git(repo, "commit", "-qam", "upstream")
    _git(repo, "update-ref", "refs/remotes/origin/main", "main")
    _git(repo, "checkout", "-q", "custom")
    return repo


def test_strategy_parser_defaults_malformed_config_to_switch() -> None:
    assert parse_parked_branch_strategy({"updates": {"parked_branch_strategy": "update_in_place"}}) is ParkedBranchStrategy.UPDATE_IN_PLACE
    assert parse_parked_branch_strategy({"updates": {"parked_branch_strategy": "unknown"}}) is ParkedBranchStrategy.SWITCH


def test_clean_custom_branch_merge_rehearsal_has_no_conflicts(custom_branch_repo: Path) -> None:
    result = rehearse_custom_branch_merge(
        GIT, custom_branch_repo, current_branch="custom", target_ref="main")
    assert result.has_conflicts is False
    assert result.conflicting_paths == ()
    assert result.git_error == ""


def test_clean_custom_branch_prepare_path_allows_in_place_update(
    custom_branch_repo: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_main = SimpleNamespace(
        PROJECT_ROOT=custom_branch_repo,
        _assess_parked_branch_switch=update_cmd._assess_parked_branch_switch,
        _stash_local_changes_if_needed=lambda *_args, **_kwargs: None,
    )
    monkeypatch.setattr(update_cmd, "_m", lambda: fake_main)
    monkeypatch.setattr("hermes_cli.config.load_config", lambda: {"updates": {"parked_branch_strategy": "update_in_place"}})
    monkeypatch.setattr(update_cmd, "_target_would_move_head", lambda *_args: False)

    plan = update_cmd._prepare_checkout_for_update(
        GIT,
        "main",
        "custom",
        is_fork=False,
        assume_yes=True,
        gateway_mode=False,
        gw_input_fn=None,
        switch_branch=False,
        target_ref="origin/main",
        _windows_gateway_resume=None,
    )

    assert plan.in_place_update is True
    assert plan.commit_count == 1
    assert _git(custom_branch_repo, "branch", "--show-current").stdout.strip() == "custom"


def test_conflicting_custom_branch_update_stops_before_mutation_and_writes_report(
    custom_branch_repo: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
) -> None:
    (custom_branch_repo / "shared.txt").write_text("personal conflict\n", encoding="utf-8")
    _git(custom_branch_repo, "add", "shared.txt")
    _git(custom_branch_repo, "commit", "-qm", "conflicting personal patch")
    branch_before = _git(custom_branch_repo, "branch", "--show-current").stdout.strip()
    head_before = _git(custom_branch_repo, "rev-parse", "HEAD").stdout.strip()
    tree_before = _git(custom_branch_repo, "status", "--porcelain").stdout

    fake_main = SimpleNamespace(
        PROJECT_ROOT=custom_branch_repo,
        _assess_parked_branch_switch=update_cmd._assess_parked_branch_switch,
    )
    monkeypatch.setattr(update_cmd, "_m", lambda: fake_main)
    monkeypatch.setattr("hermes_cli.config.load_config", lambda: {"updates": {"parked_branch_strategy": "update_in_place"}})
    monkeypatch.setattr("hermes_constants.get_default_hermes_root", lambda: tmp_path)
    monkeypatch.setattr(update_cmd, "_resume_paused_gateways_at_exit", lambda *_args: None)

    with pytest.raises(SystemExit) as exc_info:
        update_cmd._prepare_checkout_for_update(
            GIT,
            "main",
            "custom",
            is_fork=False,
            assume_yes=True,
            gateway_mode=False,
            gw_input_fn=None,
            switch_branch=False,
            target_ref="origin/main",
            _windows_gateway_resume=None,
        )

    assert exc_info.value.code == 1
    assert _git(custom_branch_repo, "branch", "--show-current").stdout.strip() == branch_before
    assert _git(custom_branch_repo, "rev-parse", "HEAD").stdout.strip() == head_before
    assert _git(custom_branch_repo, "status", "--porcelain").stdout == tree_before
    assert _git(custom_branch_repo, "stash", "list").stdout.strip() == ""

    output = capsys.readouterr().out
    assert "shared.txt" in output
    assert "git -C" in output and "merge origin/main" in output
    assert "latest-conflict.md" in output

    reports = sorted((tmp_path / "logs" / "update_conflicts").glob("custom-branch-merge-*.json"))
    assert len(reports) == 1
    report = json.loads(reports[0].read_text(encoding="utf-8"))
    assert report["kind"] == "custom_branch_merge_conflict"
    assert report["conflicting_paths"] == ["shared.txt"]
    assert report["manual_merge_command"].endswith(" merge origin/main")
    assert report["path_contexts"][0]["path"] == "shared.txt"
    assert any("conflicting personal patch" in c for c in report["path_contexts"][0]["local_commits"])
    assert any("upstream" in c for c in report["path_contexts"][0]["upstream_commits"])

    md_path = Path(report["markdown_report_path"])
    assert md_path.exists()
    md_text = md_path.read_text(encoding="utf-8")
    assert "# Hermes Custom-Branch Update Conflict Log" in md_text
    assert "`shared.txt`" in md_text
    assert "conflicting personal patch" in md_text
    assert (tmp_path / "logs" / "update_conflicts" / "latest-conflict.md").read_text(encoding="utf-8") == md_text
    assert (tmp_path / "logs" / "update_conflicts" / "latest-conflict.json").exists()


def _tree(repo: Path) -> tuple[str, str]:
    return _git(repo, "rev-parse", "HEAD").stdout, _git(repo, "status", "--porcelain").stdout


def test_background_preflight_reports_a_clean_update(custom_branch_repo: Path, tmp_path: Path) -> None:
    result = preflight_update(GIT, custom_branch_repo, hermes_root=tmp_path, fetch=False)

    assert result.status is PreflightStatus.CLEAN
    assert (result.branch, result.behind) == ("custom", 1)
    assert result.target_sha == _git(custom_branch_repo, "rev-parse", "main").stdout.strip()


def test_background_preflight_never_updates_over_uncommitted_work(custom_branch_repo: Path, tmp_path: Path) -> None:
    (custom_branch_repo / "custom.txt").write_text("half-finished\n", encoding="utf-8")
    (custom_branch_repo / "scratch.txt").write_text("untracked files do not hold an update back\n", encoding="utf-8")

    result = preflight_update(GIT, custom_branch_repo, hermes_root=tmp_path, fetch=False)

    assert result.status is PreflightStatus.DIRTY
    assert result.paths == ("custom.txt",)


def test_background_preflight_writes_the_log_to_hand_over_and_leaves_the_tree_alone(
    custom_branch_repo: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str],
) -> None:
    (custom_branch_repo / "shared.txt").write_text("mine\n", encoding="utf-8")
    _git(custom_branch_repo, "commit", "-qam", "mine")
    before = _tree(custom_branch_repo)

    assert main(["--repo", str(custom_branch_repo), "--hermes-root", str(tmp_path), "--no-fetch"]) == 0

    answer = json.loads(capsys.readouterr().out)
    assert answer["status"] == "conflict"
    assert answer["paths"] == ["shared.txt"]
    assert "shared.txt" in Path(answer["report_path"]).read_text(encoding="utf-8")
    assert _tree(custom_branch_repo) == before


def test_background_preflight_is_quiet_when_current_and_reports_a_failed_fetch(
    custom_branch_repo: Path, tmp_path: Path,
) -> None:
    offline = preflight_update(GIT, custom_branch_repo, hermes_root=tmp_path)
    assert offline.status is PreflightStatus.ERROR
    assert offline.message

    _git(custom_branch_repo, "merge", "-q", "--no-edit", "main")
    current = preflight_update(GIT, custom_branch_repo, hermes_root=tmp_path, fetch=False)
    assert (current.status, current.behind) == (PreflightStatus.UP_TO_DATE, 0)


def test_background_preflight_reports_a_fetch_that_never_answers(custom_branch_repo: Path, tmp_path: Path) -> None:
    hanging_git = [sys.executable, "-c", (
        "import subprocess, sys, time\n"
        "args = sys.argv[1:]\n"
        "time.sleep(60) if args[0] == 'fetch' else sys.exit(subprocess.call(['git', *args]))\n")]
    with patch.object(update_customizations, "_FETCH_TIMEOUT_S", 0.5):
        result = preflight_update(hanging_git, custom_branch_repo, hermes_root=tmp_path)

    assert result.status is PreflightStatus.ERROR
    assert "did not finish" in result.message
