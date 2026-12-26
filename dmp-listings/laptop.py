#!/usr/bin/env python3
"""Everything for the ÐMP listings pull request, in one file. Windows, Linux or macOS.

  python laptop.py test             get ARCADE's code, put the patch on it, build and run its tests
  python laptop.py pr --as @you     fork, push and open the pull request (asks before it does anything)

`test` needs git and what ARCADE needs to build (Rust; on Windows also Visual Studio Build Tools with C++, and LLVM).
`pr` needs ARCADE running on this computer with your @handle, and a passing `test` of the same code. It never asks for or
reads your 12 words: ARCADE itself signs, and pays from its own wallet.
"""
import argparse, base64, json, os, re, shutil, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PATCH = os.path.join(HERE, "arcade-dmp-listings.patch")
SOURCE = "https://git.arcade-nodes.com/git/@strawberry/arcade-v1"
UPSTREAM = "@strawberry/arcade-v1"
BASE = "d8e21464"  # what the patch was written on
BRANCH = "dmp-listings"
RPC = "http://127.0.0.1:8420/rpc"
WINDOWS = os.name == "nt"

# (what, cargo arguments, fewest tests that must run)
TESTS = [
    ("the ÐMP rules, on ÐMP's own published cases", ["-p", "arcade-ledger", "--lib", "dmp::"], 4),
    ("listing, selling and reorgs on a made-up chain", ["-p", "arcade-ledger", "--test", "dmp_chain"], 4),
    ("the rest of arcade-ledger's own tests", ["-p", "arcade-ledger", "--lib"], 50),
    ("the parts of arcaded it touches", ["-p", "arcaded", "--", "chains::", "commands::", "explorer::", "ordmarket::", "sizes::", "every_index_read_names_its_index"], 10),
]


def say(*a):
    print("\n==", *a, flush=True)


def stop(*a):
    print("\nSTOPPED:", *a, file=sys.stderr, flush=True)
    sys.exit(1)


def git(*args, cwd, check=True):
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode:
        stop(f"git {' '.join(args)}\n{r.stdout}{r.stderr}")
    return r


def head(repo):
    return git("rev-parse", "HEAD", cwd=repo).stdout.strip()


# ---------------- test ----------------

def get_code(repo):
    if not os.path.isdir(os.path.join(repo, ".git")):
        say("Getting ARCADE's code (a few minutes)")
        # (Line endings as they are in the repository: with Windows ones the patch would not fit.)
        if subprocess.run(["git", "clone", "-c", "core.autocrlf=false", SOURCE, repo]).returncode:
            stop("the clone failed: is git.arcade-nodes.com up?")
    if git("rev-parse", "--verify", "-q", BRANCH, cwd=repo, check=False).returncode == 0:
        git("checkout", "-q", BRANCH, cwd=repo)
        say(f"Already patched: branch {BRANCH}")
        return
    if git("config", "user.email", cwd=repo, check=False).returncode:
        stop("git has no name for you yet. Run these once, then again:\n"
             '  git config --global user.name "jonheaven"\n'
             '  git config --global user.email "194039+jonheaven@users.noreply.github.com"')
    say("Putting the patch on their newest code")
    git("checkout", "-q", "-b", BRANCH, "origin/main", cwd=repo)
    if git("am", "--3way", PATCH, cwd=repo, check=False).returncode:
        git("am", "--abort", cwd=repo, check=False)
        print(f"Their code changed in the same places. Using {BASE}, the version it was written on; it will need a merge.")
        git("reset", "-q", "--hard", BASE, cwd=repo)
        git("am", "--3way", PATCH, cwd=repo)


def cargo(repo, args):
    """cargo test, its output shown and returned."""
    cmd = ["cargo", "test", "--locked", *args]
    if WINDOWS:
        cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join("scripts", "msvc-env.ps1"), "--", *cmd]
    p = subprocess.Popen(cmd, cwd=repo, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    out = []
    for line in p.stdout:
        print(line, end="", flush=True)
        out.append(line)
    return p.wait(), "".join(out)


def test(repo, results):
    for tool in ("git", "cargo"):
        if not shutil.which(tool):
            stop(f"{tool} is not installed" + (" (https://rustup.rs)" if tool == "cargo" else ""))
    get_code(repo)
    if git("status", "--porcelain", "--untracked-files=no", cwd=repo).stdout.strip():
        stop("there are changes that aren't committed; commit them first, so what is tested is what is sent")
    log = os.path.join(HERE, "failed.txt")
    if os.path.exists(log):
        os.remove(log)  # the last run's
    rows, ok = [], True
    for what, args, least in TESTS:
        say(f"Testing {what}")
        code, out = cargo(repo, args)
        passed = sum(int(n) for n in re.findall(r"(\d+) passed", out))
        failed = sum(int(n) for n in re.findall(r"(\d+) failed", out))
        good = code == 0 and failed == 0 and passed >= least
        rows.append({"what": what, "cmd": "cargo test " + " ".join(args), "passed": passed, "failed": failed, "ok": good})
        ok = ok and good
        if not good:
            with open(log, "a", encoding="utf-8") as f:
                f.write(f"\n##### cargo test {' '.join(args)}\n{out}")
    json.dump({"commit": head(repo), "system": sys.platform, "ok": ok, "tests": rows}, open(results, "w", encoding="utf-8"), indent=1)
    say("Results")
    for r in rows:
        print(f"  {'ok    ' if r['ok'] else 'FAILED'} {r['passed']} passed, {r['failed']} failed: {r['what']}")
    if not ok:
        stop(f"not ready. Everything that went wrong is in {log}")
    print("\nAll good. Next: python laptop.py pr --as @you")


# ---------------- the pull request ----------------

def arcade_home():
    tries = [os.environ.get("ARCADE_HOME"), os.path.join(os.environ.get("LOCALAPPDATA", ""), "arcade") if WINDOWS else None,
             "/var/lib/arcade", os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "arcade")]
    for d in tries:
        if d and os.path.exists(os.path.join(d, ".cookie")):
            return d
    stop("no running ARCADE found on this computer. Start it, or set ARCADE_HOME to its data folder")


def caller():
    """A call to this computer's ARCADE, over its local HTTP (their own helper uses a Unix socket, which Python on Windows
    doesn't have)."""
    cookie = open(os.path.join(arcade_home(), ".cookie"), encoding="utf-8").read().strip()
    auth = "Basic " + base64.b64encode(cookie.encode()).decode()

    def call(req, t=300):
        params = {k: v for k, v in req.items() if k != "cmd"}
        body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": req["cmd"], "params": params}).encode()
        r = urllib.request.Request(RPC, body, {"Authorization": auth, "Content-Type": "application/json"})
        try:
            a = json.load(urllib.request.urlopen(r, timeout=t))
        except OSError as e:
            raise RuntimeError(f"can't reach ARCADE on this computer: {e}")
        if a.get("error"):
            raise RuntimeError(a["error"]["message"])
        return a["result"]
    return call


def helper(repo, call):
    """Their git push helper, with our way of calling ARCADE."""
    path = os.path.join(repo, "scripts", "git-remote-arcade")
    src = open(path, encoding="utf-8").read()
    last = "sys.exit(main() or 0)"
    if src.count(last) != 1:
        stop("their push helper changed; push with scripts/git-remote-arcade by hand")
    ns = {"__name__": "helper"}
    exec(compile(src.replace(last, ""), path, "exec"), ns)
    ns["call"] = call
    return ns


def pr(repo, results, tag):
    if not re.fullmatch(r"@?[A-Za-z0-9_]+", tag or ""):
        stop("say who you are on ARCADE: --as @you")
    fork = "@" + tag.lstrip("@") + "/arcade-v1"
    try:
        done = json.load(open(results, encoding="utf-8"))
    except (OSError, ValueError):
        stop("run `python laptop.py test` first")
    sha = head(repo)
    if not done["ok"] or done["commit"] != sha:
        stop("the tests haven't passed on this exact code. Run `python laptop.py test`")
    system = {"win32": "Windows", "darwin": "macOS"}.get(done["system"], "Linux")
    lines = "\n".join(f"- `{t['cmd']}`: {t['passed']} passed, {t['failed']} failed" for t in done["tests"])
    title, body = open(os.path.join(HERE, "PULL-REQUEST.md"), encoding="utf-8").read().split("\n", 1)
    title, body = title.lstrip("# ").strip(), body.strip().replace("{TESTS}", f"On {system}, at `{sha[:10]}`:\n\n{lines}")

    call = caller()
    h = helper(repo, call)
    os.chdir(repo)
    print(f"\n{title}\n\n{body}\n")
    say(f"This will, from ARCADE's wallet here:\n  1. fork {UPSTREAM} as {fork} (if you don't have it)\n"
        f"  2. push the branch {BRANCH} to it\n  3. open the pull request above on {UPSTREAM}\n"
        "It is public and stays on their chain, and costs a little ARCADE.")
    if input("Type yes to go ahead: ").strip().lower() != "yes":
        stop("nothing was sent")

    mid, m = h["remote_state"](fork)
    if mid is None:
        say("Forking")
        call({"cmd": "ledger.repo_fork", "from": UPSTREAM, "name": fork})
        for _ in range(240):
            time.sleep(5)
            mid, m = h["remote_state"](fork)
            if mid:
                break
        else:
            stop("the fork never got into a block")
    ref = f"refs/heads/{BRANCH}"
    if (m.get("refs") or {}).get(ref) != sha:
        say("Pushing (a few minutes: it waits for a block)")
        why = h["push"](fork, [(False, ref, ref)]).get(ref)
        if why:
            stop(f"the push failed: {why}")
        for _ in range(240):
            mid, m = h["remote_state"](fork)
            if (m.get("refs") or {}).get(ref) == sha:
                break
            time.sleep(5)
        else:
            stop("the push never got into a block; run this again later, it carries on from here")
    say("Opening the pull request")
    r = call({"cmd": "ledger.item_open", "repo": UPSTREAM, "kind": "pull", "title": title, "body": body,
              "from": fork, "manifest": mid, "head": sha, "client_ref": f"dmp-listings-{sha}"})
    say(f"Done. It shows once it is in a block (about 2.5 minutes). Transaction {r['txid']}")


def main():
    for out in (sys.stdout, sys.stderr):
        out.reconfigure(encoding="utf-8", errors="replace")  # a Windows console may not know every character
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["test", "pr"])
    ap.add_argument("--as", dest="tag", default="", help="your @handle on ARCADE (for pr)")
    ap.add_argument("--dir", default=os.path.join(os.path.expanduser("~"), "arcade-v1-dmp"), help="where ARCADE's code goes")
    a = ap.parse_args()
    results = os.path.join(HERE, "results.json")
    repo = os.path.abspath(a.dir)
    test(repo, results) if a.what == "test" else pr(repo, results, a.tag)


main()
