"""macOS TCC-safe behavior for broad file searches."""

from pathlib import Path

import pytest

from tools.builtin.files import search as file_search
from terminal_backends.local import LocalEnvironment
from tools.builtin.files.models import ExecuteResult
from tools.builtin.files.operations import ShellFileOperations
from tools.builtin.files.search import _macos_protected_search_exclusions


class RecordingEnvironment:
    def __init__(self, cwd):
        self.cwd = str(cwd)
        self.commands = []

    def execute(self, command, cwd=None, **kwargs):
        self.commands.append(command)
        if command.startswith("test -e"):
            return {"output": "exists\n", "returncode": 0}
        if command.startswith("command -v"):
            return {"output": "yes\n", "returncode": 0}
        return {"output": "", "returncode": 1}


PROTECTED_NAMES = {
    "Desktop",
    "Documents",
    "Downloads",
    "Library",
    "Movies",
    "Music",
    "Pictures",
}


def _rg_files_commands(commands):
    return [command for command in commands if "--files" in command]


def test_broad_home_search_excludes_macos_protected_folders(tmp_path):
    home = tmp_path / "Users" / "alice"

    exclusions = _macos_protected_search_exclusions(
        str(home), cwd=str(tmp_path), home=str(home), platform="darwin"
    )

    assert {Path(item).parts[0] for item in exclusions} == PROTECTED_NAMES


def test_explicit_protected_folder_search_is_not_excluded(tmp_path):
    home = tmp_path / "Users" / "alice"

    exclusions = _macos_protected_search_exclusions(
        str(home / "Downloads"), cwd=str(tmp_path), home=str(home), platform="darwin"
    )

    assert exclusions == []


def test_non_macos_search_has_no_implicit_exclusions(tmp_path):
    home = tmp_path / "home" / "alice"

    exclusions = _macos_protected_search_exclusions(
        str(home), cwd=str(tmp_path), home=str(home), platform="linux"
    )

    assert exclusions == []


@pytest.mark.platforms("macos")
def test_grep_pruned_search_still_finds_nested_protected_names(tmp_path, monkeypatch):
    """A repo-internal directory literally named 'Downloads' must still be
    searched by the pruned grep path — the exact regression --exclude-dir had."""
    home = tmp_path / "Users" / "alice"
    project = home / "work" / "repo" / "Downloads"
    project.mkdir(parents=True)
    (project / "notes.txt").write_text("needle here\n")
    protected = home / "Downloads"
    protected.mkdir()
    (protected / "secret.txt").write_text("needle protected\n")
    monkeypatch.setattr(file_search, "_HOME", str(home))
    ops = ShellFileOperations(LocalEnvironment(cwd=str(home)))
    monkeypatch.setattr(ops.shell, "has_command", lambda command, cwd=None: command == "grep")

    result = ops.search("needle", path=str(home), target="content")

    matched_paths = [m.path for m in (result.matches or [])]
    assert any("work/repo/Downloads/notes.txt" in p for p in matched_paths)
    assert not any(str(protected / "secret.txt") in p for p in matched_paths)


@pytest.mark.platforms("macos")
def test_remote_backend_never_prunes(tmp_path, monkeypatch):
    """Non-local environments get no exclusions: platform facts describe the
    controller, not the execution host (macOS controller + Linux SSH backend
    must not prune the remote's Downloads)."""
    home = tmp_path / "Users" / "alice"
    home.mkdir(parents=True)
    env = RecordingEnvironment(home)
    env.is_local = False  # remote/container-shaped backend
    ops = ShellFileOperations(env)
    monkeypatch.setattr(file_search, "_HOME", str(home))

    result = ops.search("*.txt", path=str(home), target="files")

    rg_command = _rg_files_commands(env.commands)[0]
    assert "!Downloads/**" not in rg_command
    assert result.warning is None


@pytest.mark.platforms("macos")
def test_rg_multi_root_scopes_protected_globs_and_restores_absolute_paths(monkeypatch):
    env = RecordingEnvironment("/")
    ops = ShellFileOperations(env)
    monkeypatch.setattr(file_search, "_HOME", "/Users/alice")

    def execute(command, cwd=None, **kwargs):
        env.commands.append(command)
        if command.startswith("test -e"):
            output = "not_found\n" if "'/Users/alice /repo'" in command else "exists\n"
            return {"output": output, "returncode": 0}
        if command.startswith("command -v rg"):
            return {"output": "/usr/bin/rg\n", "returncode": 0}
        if "--version" in command:
            return {"output": "ripgrep 14.1.1\n", "returncode": 0}
        if "--files" in command:
            return {
                "output": "repo/Downloads/visible.txt\nUsers/alice/safe.txt\n",
                "returncode": 0,
            }
        raise AssertionError(command)

    env.execute = execute
    result = ops.search(
        "*.txt", path="/Users/alice /repo", target="files", order="modified"
    )

    commands = _rg_files_commands(env.commands)
    assert len(commands) == 1
    command = commands[0]
    assert command.startswith("set -o pipefail; cd '/' && ")
    assert "--sortr=modified" in command
    assert "'!Users/alice/Downloads/**'" in command
    assert "'!repo/Downloads/**'" not in command
    assert "'Users/alice' 'repo'" in command
    assert result.files == [
        "/repo/Downloads/visible.txt",
        "/Users/alice/safe.txt",
    ]


@pytest.mark.platforms("macos")
def test_rg_scoped_multi_root_terminates_options_before_dash_prefixed_root(monkeypatch):
    env = RecordingEnvironment("/Users/alice")
    ops = ShellFileOperations(env)
    monkeypatch.setattr(file_search, "_HOME", "/Users/alice")

    def execute(command, cwd=None, **kwargs):
        env.commands.append(command)
        if command.startswith("test -e"):
            output = "not_found\n" if "'., --version'" in command else "exists\n"
            return {"output": output, "returncode": 0}
        if command.startswith("command -v rg"):
            return {"output": "/usr/bin/rg\n", "returncode": 0}
        if "--files" in command:
            return {"output": "", "returncode": 0}
        raise AssertionError(command)

    env.execute = execute
    result = ops.search("*.txt", path="., --version", target="files")

    command = _rg_files_commands(env.commands)[0]
    assert "cd '/Users/alice' &&" in command
    assert " -- '.' '--version'" in command
    assert result.error is None


@pytest.mark.platforms("macos")
def test_real_ripgrep_does_not_descend_into_protected_folder(tmp_path, monkeypatch):
    home = tmp_path / "Users" / "alice"
    safe = home / "safe"
    protected = home / "Downloads"
    safe.mkdir(parents=True)
    protected.mkdir()
    (safe / "visible.txt").write_text("needle")
    (protected / "protected.txt").write_text("needle")
    monkeypatch.setattr(file_search, "_HOME", str(home))
    ops = ShellFileOperations(LocalEnvironment(cwd=str(home)))

    result = ops.search("needle", path=str(home), target="content")

    paths = [match.path for match in result.matches]
    assert any("visible.txt" in path for path in paths)
    assert all("protected.txt" not in path for path in paths)


@pytest.mark.platforms("macos")
@pytest.mark.parametrize("session_dir, root", [(".", "."), (".", "{home}"), ("work", "{home}"), ("work", "..")])
@pytest.mark.parametrize("target", ["content", "files"])
def test_broad_search_skips_protected_folders_and_network_mounts_from_any_session_dir(
        tmp_path, monkeypatch, session_dir, root, target):
    """The skip follows the searched root, not the session directory, whose own ``Downloads`` stays visible."""
    home = tmp_path / "Users" / "alice"
    for folder in ("Downloads", "Containers [vm]", "work/Downloads"):
        (home / folder / "needle_dir").mkdir(parents=True)
        (home / folder / "needle.txt").write_text("needle")
    monkeypatch.setattr(file_search, "_HOME", str(home))
    monkeypatch.setattr(file_search, "network_mounts", lambda: [str(home / "Containers [vm]")])
    ops = ShellFileOperations(LocalEnvironment(cwd=str(home / session_dir)))

    result = ops.search("needle" if target == "content" else "needle*", path=root.format(home=home), target=target)

    found = {str((home / session_dir / p).resolve().relative_to(home.resolve()))
             for p in (result.files if target == "files" else [m.path for m in result.matches])}
    assert found == {"work/Downloads/needle.txt"} | ({"work/Downloads/needle_dir"} if target == "files" else set())
    assert "Skipped network mounts during broad search: Containers [vm]" in result.warning

    direct = ops.search("needle", path=str(home / "Containers [vm]"), target="content")
    assert len(direct.matches) == 1


def test_mount_holding_the_home_folder_is_searched(tmp_path, monkeypatch):
    home = tmp_path / "Users" / "alice"
    monkeypatch.setattr(file_search, "network_mounts", lambda: [str(home), str(home / "nas")])

    exclusions = _macos_protected_search_exclusions(
        str(tmp_path / "Users"), cwd=str(tmp_path), home=str(home), platform="darwin")

    assert "alice" not in exclusions
    assert "alice/nas" in exclusions


@pytest.mark.platforms("macos")
def test_zero_match_hints_do_not_enter_skipped_folders(tmp_path, monkeypatch):
    home = tmp_path / "Users" / "alice"
    (home / "Downloads").mkdir(parents=True)
    (home / "Downloads" / "secret.txt").write_text("NEEDLE")
    monkeypatch.setattr(file_search, "_HOME", str(home))
    monkeypatch.setattr(file_search, "network_mounts", list)
    ops = ShellFileOperations(LocalEnvironment(cwd=str(home)))

    result = ops.search("needle", path=str(home), target="content")

    assert "secret.txt" not in result.warning


def test_zero_match_hints_share_one_time_allowance(tmp_path, monkeypatch):
    """A root too large for the first hint scan is not walked again for the others."""
    ops = ShellFileOperations(LocalEnvironment(cwd=str(tmp_path)))
    probes = []

    def timed_out(words, *args, timeout, **kwargs):
        probes.append(timeout)
        return ExecuteResult(stdout="", exit_code=124)

    monkeypatch.setattr(ops.searcher, "_run_rg_bounded", timed_out)

    hint = ops.searcher._zero_match_probe("needle.x", str(tmp_path), None)

    assert len(probes) == 1
    assert "too large" in hint
