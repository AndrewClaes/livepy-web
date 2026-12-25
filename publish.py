#!/usr/bin/env python3
"""
publish.py  -  put this folder on GitHub
========================================
    python3 publish.py "What changed"       build, show what changes, ask, push
    python3 publish.py --dry-run            only show it
    python3 publish.py --setup git@github.com:NAME/livepy-web.git 123+NAME@users.noreply.github.com
                                            once: where to, and the address in the public commits

Git stays in the LivePy folder. This sends a snapshot of livepy-web/ only, as one new commit on
GitHub: not the rest of LivePy, not your own history of auto-commits, and not your email address
(GitHub's no-reply address is in github.com/settings/emails).
"""
import argparse
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
KEEP_HOME = ["CLAUDE.md", "HANDOVER.md"]       # working notes: not on GitHub. Empty the list to publish them too
LAST = "refs/livepy-web/published"             # the last commit that was pushed


def git(*args, env=None, fail=True):
    done = subprocess.run(["git", "-C", str(HERE), *args], capture_output=True, text=True, env={**os.environ, **(env or {})})
    if done.returncode and fail:
        sys.exit(f"git {args[0]}: {done.stderr.strip()}")
    return done.stdout.strip() if done.returncode == 0 else ""


def snapshot():
    """The files of the last commit in this folder, without KEEP_HOME, as a git tree."""
    folder = git("rev-parse", "--show-prefix").rstrip("/")
    with tempfile.TemporaryDirectory() as temp:                 # its own index: yours is not touched
        env = {"GIT_INDEX_FILE": str(Path(temp) / "index")}
        git("read-tree", f"HEAD:{folder}" if folder else "HEAD", env=env)
        top = git("rev-parse", "--show-toplevel")
        for name in KEEP_HOME:
            git("-C", top, "update-index", "--force-remove", name, env=env)
        return git("write-tree", env=env)


def main():
    parser = argparse.ArgumentParser(description="Put livepy-web on GitHub.")
    parser.add_argument("message", nargs="?", default=f"Update {date.today()}")
    parser.add_argument("--setup", nargs=2, metavar=("URL", "EMAIL"))
    parser.add_argument("--dry-run", action="store_true", help="show what would change, push nothing")
    options = parser.parse_args()

    if options.setup:
        url, email = options.setup
        if not email.endswith("@users.noreply.github.com"):
            sys.exit("The email must be GitHub's no-reply address (github.com/settings/emails): it becomes public.")
        git("config", "livepyweb.url", url)
        git("config", "livepyweb.email", email)
        return print(f"Ready: python3 publish.py sends livepy-web/ to {url}")
    url, email = git("config", "livepyweb.url", fail=False), git("config", "livepyweb.email", fail=False)
    if not url or not email:
        sys.exit("First tell me where to: see --setup at the top of publish.py.")

    if subprocess.run([sys.executable, str(HERE / "build.py")]).returncode:      # also checks, and commits here
        sys.exit("Not published: the build failed.")
    if git("status", "--porcelain", "--", "."):
        sys.exit("Not published: livepy-web/ has changes that are not committed.")

    answer = subprocess.run(["git", "ls-remote", url, "refs/heads/main"], capture_output=True, text=True)
    if answer.returncode:
        sys.exit(f"Can't reach {url}:\n{answer.stderr.strip()}")
    online, last = answer.stdout.split("\t")[0], git("rev-parse", "-q", "--verify", LAST, fail=False)
    if online != last:
        sys.exit("Not published: GitHub has something this computer didn't put there (a file added on the website?).\n"
                 "Nothing was changed. A new repository must be empty: no README, no license.")

    tree = snapshot()
    if last and git("rev-parse", f"{last}^{{tree}}") == tree:
        return print("GitHub is already up to date.")
    print(f"\nTo {url}:")
    print(git("diff", "--stat=100", last, tree) if last else git("ls-tree", "-r", "--full-tree", "--name-only", tree))
    if options.dry_run:
        return print("\nOnly a look: nothing was pushed.")
    if input(f"\nPublish this as “{options.message}”? [y/N] ").strip().lower() not in ("y", "yes"):
        return print("Not published.")

    who = {"GIT_AUTHOR_EMAIL": email, "GIT_COMMITTER_EMAIL": email}
    commit = git("commit-tree", tree, *(["-p", last] if last else []), "-m", options.message, env=who)
    # postBuffer: send it in one piece. Above 1 MB git sends chunks, and GitHub can answer those with "HTTP 400"
    if subprocess.run(["git", "-C", str(HERE), "-c", "http.postBuffer=104857600", "push", url, f"{commit}:refs/heads/main"]).returncode:
        sys.exit("Not published: the push failed (see above).")
    git("update-ref", LAST, commit)
    print("Published.")


if __name__ == "__main__":
    main()
