"""Tests for package/contents/code/fetch.py: the token never reaches the output; every failure has a kind; the
freshest valid login is used."""

import importlib.util
import io
import json
import time
import urllib.error
from email.message import Message
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location("fetch", Path(__file__).parent.parent / "package/contents/code/fetch.py")
fetch = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fetch)

SECRET = "sk-ant-oat01-SECRET-never-shown"
RESPONSE = {
    "five_hour": {"utilization": 9.0, "resets_at": "2026-11-23T14:30:00+00:00", "used_dollars": None},
    "seven_day": {"utilization": 41.0, "resets_at": "2026-11-27T23:00:00+00:00"},
    "seven_day_opus": None,
    "seven_day_oauth_apps": {"utilization": 3.0, "resets_at": None},
    "extra_usage": {"is_enabled": False, "utilization": 16.4, "used_credits": 1641.0},
    "spend": {"used": {"amount_minor": 1641}},
    "limits": [
        {"kind": "session", "percent": 9, "resets_at": "x", "scope": None},
        {"kind": "weekly_scoped", "percent": 15, "resets_at": "2026-11-27T23:00:00+00:00",
         "scope": {"model": {"id": None, "display_name": "Fable"}}},
    ],
}


@pytest.fixture
def creds(tmp_path, monkeypatch):
    def make(expires_in=3600, token=SECRET):
        p = tmp_path / "credentials.json"
        p.write_text(json.dumps({"claudeAiOauth": {"accessToken": token, "expiresAt": (time.time() + expires_in) * 1000}}))
        monkeypatch.setenv("CLAUDE_USAGE_CREDENTIALS", str(p))

    return make


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def opener(body=None, http=None, retry_after=None, exc=None, seen=None):
    def open_(req, timeout):
        if seen is not None:
            seen.update(url=req.full_url, headers=dict(req.headers))
        if exc:
            raise exc
        if http:
            h = Message()
            if retry_after:
                h["Retry-After"] = retry_after
            raise urllib.error.HTTPError(req.full_url, http, "err", h, None)
        return Resp(json.dumps(body).encode())

    return open_


def run_main(monkeypatch, capsys, open_):
    monkeypatch.setattr(fetch.urllib.request, "urlopen", open_)
    monkeypatch.setattr(fetch, "fetch", lambda now, opener=open_: fetch.__dict__["_real_fetch"](now, opener))
    assert fetch.main() == 0
    return capsys.readouterr().out


fetch._real_fetch = fetch.fetch


def test_success_sends_token_and_keeps_only_plan_limits(creds):
    creds()
    seen = {}
    data = fetch.fetch(time.time(), opener(RESPONSE, seen=seen))
    assert seen["url"] == fetch.URL
    assert seen["headers"]["Authorization"] == f"Bearer {SECRET}"
    assert seen["headers"]["Anthropic-beta"] == fetch.BETA
    assert set(data) == {"five_hour", "seven_day", "limits"}
    assert data["five_hour"] == {"utilization": 9.0, "resets_at": "2026-11-23T14:30:00+00:00"}
    assert data["limits"] == [{"kind": "weekly_scoped", "percent": 15, "resets_at": "2026-11-27T23:00:00+00:00",
                               "scope": {"model": {"display_name": "Fable"}}}]


@pytest.mark.parametrize("http,kind", [(401, "auth"), (403, "auth"), (429, "ratelimit"), (500, "server")])
def test_http_errors_have_kinds(creds, http, kind):
    creds()
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(http=http))
    assert e.value.kind == kind


def test_retry_after_is_passed_on(creds):
    creds()
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(http=429, retry_after="120"))
    assert e.value.retry_after == 120


def test_offline_vs_unreachable(creds, monkeypatch):
    creds()
    monkeypatch.setattr(fetch, "network_up", lambda: False)
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(exc=urllib.error.URLError("no route")))
    assert e.value.kind == "offline"
    monkeypatch.setattr(fetch, "network_up", lambda: True)
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(exc=urllib.error.URLError("timeout")))
    assert e.value.kind == "unreachable"


def test_expired_or_missing_login_makes_no_request(creds, tmp_path, monkeypatch):
    creds(expires_in=-60)
    seen = {}
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(RESPONSE, seen=seen))
    assert (e.value.kind, seen) == ("auth", {})
    monkeypatch.setenv("CLAUDE_USAGE_CREDENTIALS", str(tmp_path / "missing.json"))
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(RESPONSE))
    assert e.value.kind == "auth"


def test_unexpected_response_is_a_server_problem(creds):
    creds()
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener({"something": 1}))
    assert e.value.kind == "server"


@pytest.mark.parametrize("case", [{"body": RESPONSE}, {"http": 401}, {"http": 429}, {"http": 500},
                                  {"exc": urllib.error.URLError("x")}, {"exc": RuntimeError(SECRET)}])
def test_output_never_contains_the_token(creds, monkeypatch, capsys, case):
    creds()
    out = run_main(monkeypatch, capsys, opener(**case))
    assert SECRET not in out
    parsed = json.loads(out)
    assert parsed["ok"] is ("body" in case)


# Which login is used: Claude Code renews only the config folder it runs with, so ~/.claude can expire while a
# ~/.claude-infinitary-* folder holds a fresh login for the same account (the widget asked to sign in daily).
ACCOUNT = "4f1c2a9e-0d3b-4c6e-9a51-7b8e2f6d1c30"
OTHER_ACCOUNT = "b7d0e3f2-6a1c-4e59-8f24-1c9a7e3b5d82"


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.delenv("CLAUDE_USAGE_CREDENTIALS", raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))

    def login(folder, token, expires_in, account=ACCOUNT):
        d = tmp_path / folder
        d.mkdir()
        (d / ".credentials.json").write_text(json.dumps({"claudeAiOauth": {
            "accessToken": token, "refreshToken": "sk-ant-ort01-refresh", "expiresAt": int((time.time() + expires_in) * 1000),
            "scopes": ["user:inference", "user:profile"], "subscriptionType": "max", "accountUuid": account}}))
        return d / ".credentials.json"

    return login


def sent_token():
    seen = {}
    fetch.fetch(time.time(), opener(RESPONSE, seen=seen))
    return seen["headers"]["Authorization"].removeprefix("Bearer ")


def test_expired_claude_folder_falls_back_to_a_valid_infinitary_login(home):
    home(".claude", "sk-ant-oat01-home-expired", -3600)
    home(".claude-infinitary-01863cfd", "sk-ant-oat01-infinitary", 5 * 3600)
    assert sent_token() == "sk-ant-oat01-infinitary"


def test_latest_expiry_wins_and_the_claude_folders_account_comes_first(home):
    home(".claude", "sk-ant-oat01-home", 3600)
    home(".claude-infinitary-aaaa", "sk-ant-oat01-same-later", 7 * 3600)
    home(".claude-infinitary-bbbb", "sk-ant-oat01-other-latest", 8 * 3600, account=OTHER_ACCOUNT)
    assert sent_token() == "sk-ant-oat01-same-later"


def test_another_account_is_used_when_the_claude_folders_account_has_no_valid_login(home):
    home(".claude", "sk-ant-oat01-home-expired", -60)
    home(".claude-infinitary-bbbb", "sk-ant-oat01-other", 3600, account=OTHER_ACCOUNT)
    assert sent_token() == "sk-ant-oat01-other"


def test_every_login_expired_asks_to_sign_in_without_a_request(home):
    home(".claude", "sk-ant-oat01-home-expired", -60)
    home(".claude-infinitary-01863cfd", "sk-ant-oat01-infinitary-expired", -10)
    seen = {}
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(RESPONSE, seen=seen))
    assert (e.value.kind, str(e.value), seen) == ("auth", fetch.EXPIRED, {})


def test_credentials_override_is_the_only_file_read(home, monkeypatch):
    override = home("elsewhere", "sk-ant-oat01-override-expired", -60)
    home(".claude-infinitary-01863cfd", "sk-ant-oat01-infinitary", 3600)
    monkeypatch.setenv("CLAUDE_USAGE_CREDENTIALS", str(override))
    with pytest.raises(fetch.UsageError) as e:
        fetch.fetch(time.time(), opener(RESPONSE))
    assert str(e.value) == fetch.EXPIRED
