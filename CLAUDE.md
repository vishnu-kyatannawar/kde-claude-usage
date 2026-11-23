# CLAUDE.md

KDE Plasma 6 panel widget for Claude plan limits, ported from xixas/gnome-claude-usage (follow its `PORTING.md`
when rules change). Personal project: never billed. Start with `README.md`.

| Task | Command |
|---|---|
| Tests | `make test` (node + pytest; `uvx pytest -q tests/fetch_test.py` if pytest isn't installed) |
| Lint | `make lint` |
| Install for this user | `make install`, then `systemctl --user restart plasma-plasmashell` to reload |
| Release | bump `Version` in `package/metadata.json` + CHANGELOG, merge, push `vX.Y.Z` |

## Rules

- All rules live in `package/contents/code/limits.js`; QML only fetches and draws. Keep it plain ES2017 functions
  (Qt's JS engine): no modules, `??=`, `Object.fromEntries`, `findLastIndex` or object spread.
- `fetch.py` is the only code that touches the token: never put it in argv, output, logs or config, never renew it.
  `tests/fetch_test.py` guards this.
- Default poll: every 5 minutes (once a minute draws HTTP 429).
- Work on a branch, merge into `main` fast-forward only. Push with the `github.com-personal` SSH alias; `gh` with
  `GH_TOKEN=$(gh auth token --user vishnu-kyatannawar)`.
