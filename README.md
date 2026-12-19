# Claude Usage — KDE Plasma panel widget

A Plasma 6 panel widget that shows your Claude plan limits (session, week, model limits) in the panel, coloured
by whether you're **on track** to reach the reset. A port of Vikas Kyatannawar's
[gnome-claude-usage](https://github.com/xixas/gnome-claude-usage) GNOME Shell extension, following its
[`PORTING.md`](https://github.com/xixas/gnome-claude-usage/blob/main/PORTING.md): the same rules, colours,
verdicts and settings, plus one extra weekly mode (90/10 budget).

> Unofficial. Not affiliated with or endorsed by Anthropic. "Claude" is a trademark of Anthropic.

## What it shows

- **Panel:** a gauge icon and the session % first, always. The week and model limits (`W 66%`, `F 100%`) join it
  only when they're amber or red (or always, if you choose), each in its own colour, then a countdown: ⏰ to the
  session reset (or the reset of the red limit that stops you first), ⌛ to when a limit will run out first.
- **Colour** answers "will this stop me before it resets?": green = fine; amber = you'll end the window at ≥ 95%,
  or a weekly run-out is coming; red = used up, ≤ 2% left, or it runs out before the reset soon (within 1 h for
  the session, one working day for weekly limits) or at ≥ 90% used.
- **Popup:** a one-line verdict naming the limit that sets the colour, then every limit with a bar, its reset
  time and pace, when the numbers were updated, Refresh, and Sign in… when the login is missing or expired.
- **Problems shown clearly:** offline, can't reach Anthropic, sign-in needed, too many requests (backs off, honours
  `Retry-After`), service errors, numbers older than 3 refreshes. Your last numbers stay visible in grey.

Pace = projected % at reset = `used% × window ÷ elapsed` (elapsed floored at 10% of the window). The session counts
real time and also your last 30 minutes. Weekly limits count, by your choice:

| Mode | Weekly time counted |
|---|---|
| Working hours (default) | Only your working days and hours (Mon–Fri 9 AM–7 PM by default) |
| All hours | Calendar time |
| 90/10 budget | Every hour, weighted: Monday–Friday hold 90% of the week, the weekend 10% (a weekday hour counts 1.26, a weekend hour 0.35) |

## How it gets the numbers

`package/contents/code/fetch.py` calls `https://api.anthropic.com/api/oauth/usage` (the endpoint Claude Code's
`/usage` uses) with the OAuth token Claude Code stores in `~/.claude/.credentials.json`. Claude Code renews only the
config folder it runs with, so the helper also reads each `~/.claude-infinitary-*/.credentials.json` (Claude Code run
with `CLAUDE_CONFIG_DIR` by the Infinitary app) and uses the login that stays valid longest, preferring the account
signed in to `~/.claude`. Set `CLAUDE_USAGE_CREDENTIALS` to a credentials file to use that file alone. The token is read
in that process for each request and sent only to `api.anthropic.com`; it is never passed as an argument, printed or
stored, and never renewed (only Claude Code renews it — open Claude Code, or use Sign in…). The helper prints only
the plan-limit percentages and reset times; the widget keeps the last of those in its config so a restart shows
them. The endpoint is undocumented and may change or stop working at any time.

Needs: Plasma 6, Python 3, and [Claude Code](https://claude.com/claude-code) signed in with a Claude subscription.

## Noctalia (niri and other Wayland compositors)

The same widget for the [Noctalia](https://noctalia.dev) shell (5.8 or later): the bar item (gauge, session %,
amber/red limits, countdown) and, on click, the popup with the verdict, every limit, Refresh and Sign in…. It lives in
`noctalia/claude-usage/`, a Noctalia plugin. Its Luau entries only draw; `view.mjs` (node) loads the same `limits.js`
and runs the same `fetch.py`, so both widgets apply the same rules. Settings are the Plasma widget's, under
**Settings → Plugins → Claude Usage**.

```sh
make install-noctalia   # copy it to ~/.local/share/noctalia/plugins/claude-usage and enable it
```

Then add **Claude Usage** to a bar in Noctalia's settings, or in a file in `~/.config/noctalia/`:

```toml
[widget.claude-usage]
type = "vishnu-kyatannawar/claude-usage:usage"

[bar.default]
end = ["claude-usage", "tray", "notifications", "network", "volume", "battery", "control-center", "session"]
```

Needs Noctalia, Node.js and Python 3 on `PATH`. The plugin keeps its last numbers in Noctalia's plugin data folder
(`~/.local/state/noctalia/plugins/data/vishnu-kyatannawar/claude-usage/state.json`), never the token.

## Install

From a release: download `kde-claude-usage-VERSION.plasmoid`, then

```sh
kpackagetool6 -t Plasma/Applet -i kde-claude-usage-VERSION.plasmoid   # -u to upgrade
```

From source: `make install`. Then right-click the panel → **Add or Manage Widgets…** → **Claude Usage**, and drag it
to the panel. Settings: right-click the widget → **Configure Claude Usage…**.

## Develop

```sh
make test     # limits.js scenarios (node, the cases from gnome-claude-usage plus 90/10), the Noctalia view, fetch.py (pytest)
make lint     # qmllint + py_compile + node --check
make install  # install or upgrade for this user; then restart plasmashell or re-add the widget
make install-noctalia  # the Noctalia plugin; Noctalia reloads it by itself
plasmawindowed io.github.vishnu_kyatannawar.claudeusage   # run it in a window
```

`package/contents/code/limits.js` holds every rule (a QML JavaScript library; the tests load the same file in
node). `contents/ui/main.qml` fetches, backs off and renders; the other QML files only draw.

Release: bump `Version` in `package/metadata.json`, add a `CHANGELOG.md` entry, merge to `main`, then push a
`vX.Y.Z` tag. The release workflow runs the tests and attaches `kde-claude-usage-X.Y.Z.plasmoid`.

## License

MIT. The rules and their tests are ported from gnome-claude-usage (MIT, © xixas).
