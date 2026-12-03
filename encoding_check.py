"""Check tracked files for UTF-8, BOM, line-ending and mojibake problems."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

DEFAULT_FILES = ("frontend/index.html", "frontend/schema.json")

# UTF-8 text that has been decoded as Windows-1252 produces these sequences:
# "ć" (c4 87) -> "Ä‡", "€" (e2 82 ac) -> "â€š¬", "·" (c2 b7) -> "Â·".
# The final entry is a generic UTF-8 lead byte and is intentionally broader
# than the specific sequences above.
MOJIBAKE = {
    "Lovcen corruption \u00c4\u2021": "\u00c4\u2021",
    "€ corruption \u00e2\u201a\u00ac": "\u00e2\u201a\u00ac",
    "· corruption \u00c2\u00b7": "\u00c2\u00b7",
    "generic \u00c3": "\u00c3",
}


def find_git() -> str:
    """Return the full path to git, or exit if it is not installed."""
    git = shutil.which("git")
    if not git:
        raise SystemExit("git executable not found on PATH")
    return git


def read_head(git: str, repo: Path, path: str) -> bytes | None:
    """Read the HEAD version of a repository-relative file, if it exists."""
    try:
        return subprocess.check_output(
            [git, "show", f"HEAD:{path}"],
            cwd=repo,
            stderr=subprocess.PIPE,
        )
    except subprocess.CalledProcessError as exc:
        detail = exc.stderr.decode("utf-8", "replace").strip()
        reason = detail or f"git exited with status {exc.returncode}"
        print(f"  HEAD: unavailable ({reason})")
        return None
    except OSError as exc:
        print(f"  HEAD: unavailable ({exc})")
        return None


def read_working(repo: Path, path: str) -> bytes | None:
    """Read the working-copy bytes, reporting a missing or unreadable file."""
    try:
        return (repo / path).read_bytes()
    except OSError as exc:
        print(f"  WORKING: unavailable ({exc})")
        return None


def decode_text(data: bytes, label: str) -> str | None:
    """Decode UTF-8 bytes, reporting the error position on failure."""
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as exc:
        print(f"  {label}: UTF-8 DECODE ERROR at {exc.start}")
        return None


def check_file(git: str, repo: Path, path: str) -> bool:
    """Compare the HEAD and working-copy encodings of one file.

    Returns False only when neither snapshot could be read.
    """
    print(f"\n=== {path} ===")
    git_path = Path(path).as_posix()
    raw_snapshots = [
        ("HEAD", read_head(git, repo, git_path)),
        ("WORKING", read_working(repo, path)),
    ]

    # Decode each available snapshot once and reuse the result for every check.
    snapshots = [
        (label, data, decode_text(data, label)) for label, data in raw_snapshots if data is not None
    ]
    if not snapshots:
        print("  No readable snapshots; skipping.")
        return False

    # 1. UTF-8 decode and BOM
    for label, data, text in snapshots:
        has_bom = data.startswith(b"\xef\xbb\xbf")
        if text is not None:
            print(f"  {label}: UTF-8 OK, BOM={has_bom}, len={len(text)} chars")

    # 2. Line endings
    for label, data, _ in snapshots:
        crlf = data.count(b"\r\n")
        lf = data.count(b"\n") - crlf
        print(f"  {label}: CRLF={crlf}, LF={lf}")

    # 3. Count U+0107 (ć)
    for label, _, text in snapshots:
        if text is None:
            continue
        count = text.count("\u0107")
        print(f"  {label}: U+0107 count = {count}")

    # 4. Mojibake sequences
    for label, _, text in snapshots:
        if text is None:
            continue
        print(f"  {label} mojibake counts:")
        for name, seq in MOJIBAKE.items():
            count = text.count(seq)
            if count:
                print(f"    {name}: {count}")
    return True


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo",
        type=Path,
        default=Path(__file__).resolve().parent,
        help="Repository root (default: directory containing this script)",
    )
    parser.add_argument(
        "files",
        nargs="*",
        default=list(DEFAULT_FILES),
        help="Repository-relative files to check",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    repo = args.repo.resolve()
    if not repo.is_dir():
        print(f"Repository directory not found: {repo}", file=sys.stderr)
        return 2

    git = find_git()
    failed = False
    for path in args.files:
        try:
            if not check_file(git, repo, path):
                failed = True
        except (OSError, subprocess.SubprocessError) as exc:
            print(f"Error: {path}: {exc}", file=sys.stderr)
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
