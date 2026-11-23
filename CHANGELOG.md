# Changelog

## [Unreleased]

## [0.1.0] - 2026-11-23

### Added
- Plasma 6 panel widget ported from [gnome-claude-usage](https://github.com/xixas/gnome-claude-usage): session,
  week and model limits in the panel coloured by pace, countdown, a popup with the verdict and every limit,
  problem states (offline, unreachable, sign-in, rate limit, server, old numbers) and the same settings.
- Weekly pace mode "90/10 budget": Monday–Friday get 90% of the week, the weekend 10%.
- `fetch.py` helper: reads Claude Code's login in-process and prints only the plan-limit numbers.
