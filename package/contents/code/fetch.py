#!/usr/bin/env python3
"""Fetch Claude plan usage for the Plasma widget and print it as one line of JSON.

Reads Claude Code's login (claudeAiOauth.accessToken) from ~/.claude/.credentials.json and from each
~/.claude-infinitary-*/.credentials.json, uses the one valid longest (from ~/.claude's account when it has one), calls
the endpoint Claude Code's /usage uses, and prints only the plan-limit numbers:

    {"ok": true, "data": {"five_hour": {"utilization": 9.0, "resets_at": "..."}, ..., "limits": [...]}}
    {"ok": false, "kind": "offline|unreachable|auth|ratelimit|server", "message": "...", "retryAfter": 30}

The token is read here, used for one request and dropped: it is never an argument, never printed and never
written anywhere. It is never renewed either (only Claude Code renews it). Exit status is always 0, so the widget
reads every outcome the same way. Error kinds follow xixas/gnome-claude-usage PORTING.md.
"""

from __future__ import annotations

import glob
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

URL = "https://api.anthropic.com/api/oauth/usage"
BETA = "oauth-2025-04-20"
TIMEOUT = 20
EXPIRED = "Your Claude Code login expired. Open Claude Code, or sign in again."
PLAN_KEY = re.compile(r"^(five_hour|seven_day\w*)$")


class UsageError(Exception):
    def __init__(self, kind: str, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.kind = kind
        self.retry_after = retry_after


def credentials_paths() -> list[str]:
    """$CLAUDE_USAGE_CREDENTIALS alone; otherwise ~/.claude's file first, then each ~/.claude-infinitary-* folder's.

    Claude Code renews only the config folder it runs with, and its login expires after hours. The Infinitary app runs
    Claude Code with CLAUDE_CONFIG_DIR=~/.claude-infinitary-<id>, so that folder stays signed in while ~/.claude,
    renewed only by a plain `claude` run, expires.
    """
    override = os.environ.get("CLAUDE_USAGE_CREDENTIALS")
    if override:
        return [override]
    home = os.path.expanduser("~")
    return [os.path.join(home, ".claude", ".credentials.json")] + sorted(
        glob.glob(os.path.join(glob.escape(home), ".claude-infinitary-*", ".credentials.json")))


def read_login(path: str) -> dict | None:
    try:
        with open(path) as fh:
            oauth = (json.load(fh) or {}).get("claudeAiOauth")
    except (OSError, ValueError, AttributeError):
        return None
    return oauth if isinstance(oauth, dict) else {}


def read_token(now: float) -> str:
    paths = credentials_paths()
    logins = [read_login(p) for p in paths]
    found = [o for o in logins if o is not None]
    if not found:
        raise UsageError("auth", "Claude Code is not installed or not signed in.")
    signed_in = [o for o in found if o.get("accessToken")]
    if not signed_in:
        raise UsageError("auth", "Claude Code is not signed in.")

    def expires(o) -> float | None:
        e = o.get("expiresAt")
        return e / 1000 if isinstance(e, int | float) and not isinstance(e, bool) else None

    # A login without expiresAt is used as before (the API judges it) but ranks below any with a known expiry.
    valid = [o for o in signed_in if expires(o) is None or expires(o) > now]
    if not valid:
        raise UsageError("auth", EXPIRED)
    account = (logins[0] or {}).get("accountUuid")
    same = [o for o in valid if account and o.get("accountUuid") == account]
    return max(same or valid, key=lambda o: expires(o) or 0)["accessToken"]


def network_up() -> bool:
    """Whether the OS has a default route (IPv4 or IPv6): no route means offline rather than unreachable."""
    try:
        with open("/proc/net/route") as fh:
            if any(line.split()[1] == "00000000" for line in fh.readlines()[1:] if len(line.split()) > 1):
                return True
    except OSError:
        return True  # can't tell: say unreachable, the milder claim
    try:
        with open("/proc/net/ipv6_route") as fh:
            return any(line.split()[0] == "0" * 32 and line.split()[1] == "00" for line in fh if len(line.split()) > 1)
    except OSError:
        return False


def plan_only(data) -> dict:
    """The plan limits and nothing else from the response (no account or billing fields)."""
    out: dict = {}
    if not isinstance(data, dict):
        return out
    for key, value in data.items():
        if PLAN_KEY.match(key) and key != "seven_day_oauth_apps" and isinstance(value, dict):
            u = value.get("utilization")
            if isinstance(u, int | float) and not isinstance(u, bool):
                out[key] = {"utilization": u, "resets_at": value.get("resets_at")}
    scoped = []
    for entry in data.get("limits") or []:
        if not isinstance(entry, dict) or entry.get("kind") != "weekly_scoped":
            continue
        model = ((entry.get("scope") or {}).get("model") or {}).get("display_name")
        if isinstance(model, str) and isinstance(entry.get("percent"), int | float):
            scoped.append({"kind": "weekly_scoped", "percent": entry["percent"], "resets_at": entry.get("resets_at"),
                           "scope": {"model": {"display_name": model}}})
    if scoped:
        out["limits"] = scoped
    return out


def fetch(now: float, opener=urllib.request.urlopen) -> dict:
    token = read_token(now)
    req = urllib.request.Request(URL, headers={
        "Authorization": f"Bearer {token}", "anthropic-beta": BETA, "Accept": "application/json",
        "User-Agent": "kde-claude-usage"})
    del token
    try:
        with opener(req, timeout=TIMEOUT) as resp:
            body = resp.read()
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise UsageError("auth", f"Claude rejected the login (HTTP {e.code}).") from None
        if e.code == 429:
            try:
                retry = int(e.headers.get("Retry-After") or "")
            except ValueError:
                retry = None
            raise UsageError("ratelimit", "Too many requests (HTTP 429).", retry if retry and retry > 0 else None) from None
        raise UsageError("server", f"HTTP {e.code}") from None
    except (urllib.error.URLError, OSError, TimeoutError):
        raise UsageError("unreachable" if network_up() else "offline", "The request failed.") from None
    finally:
        req.headers.clear()
    try:
        data = plan_only(json.loads(body))
    except ValueError:
        data = {}
    if not [k for k in data if k != "limits"] and "limits" not in data:
        raise UsageError("server", "Unexpected response — the unofficial usage endpoint may have changed.")
    return data


def main() -> int:
    try:
        out = {"ok": True, "data": fetch(time.time())}
    except UsageError as e:
        out = {"ok": False, "kind": e.kind, "message": str(e), "retryAfter": e.retry_after}
    except Exception:  # never a traceback: it could carry request details
        out = {"ok": False, "kind": "server", "message": "Unexpected error while fetching usage.", "retryAfter": None}
    sys.stdout.write(json.dumps(out) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
