#!/usr/bin/env python3
"""Release orchestrator for uml-generator-web.

Reads configuration from environment variables (see .env.release.example),
then executes the release pipeline in order:

    1. Pre-flight checks - working tree, required tools, credentials.
    2. Quality gates     - lint, tests, and Next.js production build.
    3. Version bump      - update package.json version if RELEASE_VERSION set.
    4. Package release   - build a tar.gz archive of shippable files.
    5. Commit + push     - commit version bump (if any) and push main + tag.
    6. GitHub release    - `gh release create` with the archive attached.
                           If the release already exists (partial prior run
                           or manually published tag), automatically fall
                           back to `gh release edit --notes` +
                           `gh release upload --clobber` to keep the run
                           idempotent.

Usage:
    # Copy .env.release.example -> .env.release.local, edit values, then:
    python scripts/release.py

    # Preview without pushing / publishing:
    DRY_RUN=1 python scripts/release.py

    # Override version on the fly:
    RELEASE_VERSION=0.2.0 python scripts/release.py

Requirements:
    - Python 3.9+
    - Node.js + npm on PATH
    - `gh` CLI, authenticated (`gh auth status`)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path
from typing import Iterable

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_LOCAL = PROJECT_ROOT / ".env.release.local"
ENV_EXAMPLE = PROJECT_ROOT / ".env.release.example"

RESET = "\033[0m"
GREEN = "\033[0;32m"
YELLOW = "\033[1;33m"
RED = "\033[0;31m"
CYAN = "\033[0;36m"


def log(msg: str) -> None:
    print(f"{GREEN}[release]{RESET} {msg}")


def warn(msg: str) -> None:
    print(f"{YELLOW}[release]{RESET} {msg}")


def error(msg: str) -> None:
    print(f"{RED}[release]{RESET} {msg}", file=sys.stderr)


def step(msg: str) -> None:
    print(f"\n{CYAN}==> {msg}{RESET}")


def load_dotenv(path: Path) -> None:
    """Populate os.environ from a KEY=VALUE file. Existing env wins."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def env_bool(name: str, default: bool) -> bool:
    raw = env(name, "1" if default else "0").lower()
    return raw in {"1", "true", "yes", "on"}


def run(
    cmd: list[str],
    *,
    cwd: Path | None = None,
    check: bool = True,
    capture: bool = False,
) -> subprocess.CompletedProcess[str]:
    printable = " ".join(cmd)
    log(f"$ {printable}")
    return subprocess.run(
        cmd,
        cwd=str(cwd or PROJECT_ROOT),
        check=check,
        text=True,
        capture_output=capture,
    )


def ensure_tool(binary: str, hint: str) -> None:
    if shutil.which(binary) is None:
        raise SystemExit(f"required tool '{binary}' not found on PATH. {hint}")


def read_package_json() -> dict:
    return json.loads((PROJECT_ROOT / "package.json").read_text(encoding="utf-8"))


def write_package_version(new_version: str) -> None:
    pkg_path = PROJECT_ROOT / "package.json"
    text = pkg_path.read_text(encoding="utf-8")
    updated, count = re.subn(
        r'("version"\s*:\s*")([^"]+)(")',
        rf"\g<1>{new_version}\g<3>",
        text,
        count=1,
    )
    if count == 0:
        raise SystemExit("could not find version field in package.json")
    pkg_path.write_text(updated, encoding="utf-8")


def validate_version(version: str) -> None:
    if not re.match(r"^\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$", version):
        raise SystemExit(
            f"invalid version '{version}'. Expected X.Y.Z or X.Y.Z-tag."
        )


def git(*args: str, capture: bool = False) -> subprocess.CompletedProcess[str]:
    return run(["git", *args], capture=capture)


def working_tree_clean() -> bool:
    result = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=str(PROJECT_ROOT),
        check=True,
        text=True,
        capture_output=True,
    )
    return result.stdout.strip() == ""


def preflight(cfg: dict) -> None:
    step("Pre-flight checks")

    ensure_tool("git", "Install Git: https://git-scm.com/")
    ensure_tool("npm", "Install Node.js + npm: https://nodejs.org/")
    ensure_tool("gh", "Install GitHub CLI: https://cli.github.com/")

    # git auth
    if not working_tree_clean():
        raise SystemExit(
            "working tree has uncommitted changes. Commit or stash before releasing."
        )

    try:
        run(["gh", "auth", "status"], capture=True)
    except subprocess.CalledProcessError as exc:
        raise SystemExit("gh CLI not authenticated. Run: gh auth login") from exc

    # confirm the remote branch exists
    try:
        run(
            ["git", "rev-parse", "--verify", f"{cfg['remote']}/{cfg['branch']}"],
            capture=True,
        )
    except subprocess.CalledProcessError:
        warn(
            f"remote branch '{cfg['remote']}/{cfg['branch']}' not found; "
            "push may create it."
        )

    # confirm every path we plan to ship exists
    missing = [p for p in cfg["include_paths"] if not (PROJECT_ROOT / p).exists()]
    if missing:
        raise SystemExit(
            "RELEASE_INCLUDE_PATHS references missing paths: " + ", ".join(missing)
        )

    log("pre-flight OK")


def quality_gates(cfg: dict) -> None:
    step("Quality gates (lint / tests / build)")

    if cfg["run_lint"]:
        run(["npm", "run", "lint"])
    else:
        warn("lint skipped (RUN_LINT=0)")

    if cfg["run_tests"]:
        run(["npm", "test", "--silent"])
    else:
        warn("tests skipped (RUN_TESTS=0)")

    if cfg["run_build"]:
        run(["npm", "run", "build"])
    else:
        warn("build skipped (RUN_BUILD=0)")


def resolve_version(cfg: dict) -> tuple[str, bool]:
    pkg = read_package_json()
    current = pkg.get("version", "0.0.0")
    if cfg["version"]:
        validate_version(cfg["version"])
        if cfg["version"] != current:
            return cfg["version"], True
    return current, False


def bump_version(new_version: str, dry_run: bool) -> None:
    step(f"Bump package.json version -> {new_version}")
    if dry_run:
        warn("[dry-run] skipping package.json write")
        return
    write_package_version(new_version)


def build_archive(cfg: dict, version: str) -> Path:
    step("Package release archive")
    out_dir = PROJECT_ROOT / cfg["out_dir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    archive = out_dir / f"{cfg['artifact_name']}-v{version}.tar.gz"

    if archive.exists():
        archive.unlink()

    with tarfile.open(archive, "w:gz") as tar:
        for rel in cfg["include_paths"]:
            src = PROJECT_ROOT / rel
            tar.add(src, arcname=rel)

    size_kb = archive.stat().st_size / 1024
    log(f"archive created: {archive} ({size_kb:.1f} KiB)")
    return archive


def commit_and_push(cfg: dict, version: str, bumped: bool) -> None:
    step("Commit version bump + push to main")
    if cfg["dry_run"]:
        warn("[dry-run] would commit, push branch, tag, push tag")
        return

    if bumped:
        git("add", "package.json")
        git("commit", "-m", f"chore(release): v{version}")

    git("push", cfg["remote"], cfg["branch"])

    tag = f"v{version}"
    try:
        run(["git", "rev-parse", tag], capture=True)
        warn(f"tag {tag} already exists locally; skipping tag creation")
    except subprocess.CalledProcessError:
        git("tag", "-a", tag, "-m", f"Release {tag}")

    git("push", cfg["remote"], tag)


def read_release_notes(cfg: dict, version: str) -> str:
    if cfg["notes_file"]:
        notes_path = PROJECT_ROOT / cfg["notes_file"]
        if not notes_path.exists():
            raise SystemExit(f"RELEASE_NOTES_FILE not found: {notes_path}")
        return notes_path.read_text(encoding="utf-8")
    if cfg["notes"]:
        return cfg["notes"]
    return f"Release v{version}"


_RELEASE_EXISTS_PATTERNS = (
    "already exists",
    "release already exists",
    "already_exists",
)


def _release_already_exists(exc: subprocess.CalledProcessError) -> bool:
    """Return True when `gh release create` failed because the tag/release exists."""
    haystack = " ".join(
        part
        for part in (exc.stdout or "", exc.stderr or "")
        if part
    ).lower()
    return any(pat in haystack for pat in _RELEASE_EXISTS_PATTERNS)


def _update_existing_release(
    cfg: dict, tag: str, notes: str, archive: Path
) -> None:
    """Fallback path: overwrite the notes and re-upload the archive in place.

    Triggered when `gh release create` complains the release already exists —
    e.g. a prior partial run created the release but a later step failed, or
    the tag was published manually. `--clobber` on `release upload` makes the
    asset upload idempotent by replacing any same-named asset.
    """
    warn(f"release {tag} already exists on GitHub — falling back to edit + upload")

    edit_args = [
        "gh",
        "release",
        "edit",
        tag,
        "--repo",
        cfg["repo"],
        "--notes",
        notes,
    ]
    if cfg["prerelease"]:
        edit_args += ["--prerelease"]
    run(edit_args)

    run(
        [
            "gh",
            "release",
            "upload",
            tag,
            str(archive),
            "--repo",
            cfg["repo"],
            "--clobber",
        ]
    )


def create_github_release(cfg: dict, version: str, archive: Path) -> None:
    step("Create GitHub release")
    tag = f"v{version}"
    notes = read_release_notes(cfg, version)

    args = [
        "gh",
        "release",
        "create",
        tag,
        str(archive),
        "--repo",
        cfg["repo"],
        "--title",
        tag,
        "--notes",
        notes,
    ]
    if cfg["prerelease"]:
        args.append("--prerelease")

    if cfg["dry_run"]:
        warn(f"[dry-run] {' '.join(args)}")
        return

    # Capture output so we can inspect stderr for the "already exists" signal
    # without swallowing it — we re-emit both streams on any failure.
    try:
        run(args, capture=True)
    except subprocess.CalledProcessError as exc:
        if exc.stdout:
            sys.stdout.write(exc.stdout)
        if exc.stderr:
            sys.stderr.write(exc.stderr)
        if _release_already_exists(exc):
            _update_existing_release(cfg, tag, notes, archive)
        else:
            raise

    log(f"GitHub release published: https://github.com/{cfg['repo']}/releases/tag/{tag}")


def parse_include_paths(raw: str) -> list[str]:
    # split on whitespace or commas; keep quoted segments together
    parts: list[str] = []
    for chunk in raw.replace(",", " ").split():
        parts.append(chunk.strip())
    seen: set[str] = set()
    unique: list[str] = []
    for p in parts:
        if p and p not in seen:
            seen.add(p)
            unique.append(p)
    return unique


def collect_config() -> dict:
    include_raw = env(
        "RELEASE_INCLUDE_PATHS",
        "src next.config.js package.json package-lock.json vercel.json "
        "tsconfig.json README.md LICENSE .env.example .vercelignore",
    )

    cfg = {
        "repo": env("GITHUB_REPO"),
        "branch": env("MAIN_BRANCH", "main"),
        "remote": env("GIT_REMOTE", "origin"),
        "version": env("RELEASE_VERSION"),
        "out_dir": env("RELEASE_OUT_DIR", "release-artifacts"),
        "artifact_name": env("RELEASE_ARTIFACT_NAME", "uml-generator-web"),
        "include_paths": parse_include_paths(include_raw),
        "run_build": env_bool("RUN_BUILD", True),
        "run_tests": env_bool("RUN_TESTS", True),
        "run_lint": env_bool("RUN_LINT", True),
        "notes": env("RELEASE_NOTES"),
        "notes_file": env("RELEASE_NOTES_FILE"),
        "prerelease": env_bool("GH_PRERELEASE", False),
        "dry_run": env_bool("DRY_RUN", False),
    }

    if not cfg["repo"]:
        raise SystemExit(
            "GITHUB_REPO must be set (see .env.release.example)."
        )

    return cfg


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Release uml-generator-web.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview all actions without pushing or publishing.",
    )
    parser.add_argument(
        "--env-file",
        default=str(ENV_LOCAL),
        help="Path to release env file (default: .env.release.local).",
    )
    parser.add_argument(
        "--skip-lint", action="store_true", help="Skip `npm run lint`."
    )
    parser.add_argument(
        "--skip-tests", action="store_true", help="Skip `npm test`."
    )
    parser.add_argument(
        "--skip-build", action="store_true", help="Skip `npm run build`."
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    env_path = Path(args.env_file)
    if env_path.exists():
        load_dotenv(env_path)
        log(f"loaded {env_path}")
    else:
        warn(
            f"{env_path} not found. Falling back to process env "
            f"(copy {ENV_EXAMPLE.name} first)."
        )

    cfg = collect_config()

    if args.dry_run:
        cfg["dry_run"] = True
    if args.skip_lint:
        cfg["run_lint"] = False
    if args.skip_tests:
        cfg["run_tests"] = False
    if args.skip_build:
        cfg["run_build"] = False

    preflight(cfg)
    quality_gates(cfg)

    version, bumped = resolve_version(cfg)
    if bumped:
        bump_version(version, cfg["dry_run"])
    else:
        log(f"using existing package.json version: {version}")

    archive = build_archive(cfg, version)
    commit_and_push(cfg, version, bumped)
    create_github_release(cfg, version, archive)

    step(f"Release v{version} finished")
    log(f"artifact: {archive}")
    log(f"GitHub  : https://github.com/{cfg['repo']}/releases/tag/v{version}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except subprocess.CalledProcessError as exc:
        error(f"command failed with exit code {exc.returncode}: {' '.join(exc.cmd)}")
        sys.exit(exc.returncode)
    except KeyboardInterrupt:
        error("aborted by user")
        sys.exit(130)
