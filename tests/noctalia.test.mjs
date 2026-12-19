// The Noctalia bar widget draws what noctalia/claude-usage/view.mjs prints, so these check that it shows what the
// Plasma widget shows (the ask: the same pace widget under niri), for a normal reading, a lost sign-in and a 429.
// Run: TZ=Asia/Kolkata node --test tests/
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyFetch, config, emptyState, loadLimits, render, run, wantsFetch} from '../noctalia/claude-usage/view.mjs';

const L = loadLimits();
const MIN = 60e3, DAY = 24 * 60 * MIN;
// Tue 27 Oct 2026, 1:26 PM IST (the same moment as limits.test.mjs)
const NOW = new Date(2026, 9, 27, 13, 26, 0).getTime();
const GREEN = '#8ff0a4', AMBER = '#f6d32d', GREY = '#9a9996';

const iso = ms => new Date(ms).toISOString();
// fetch.py's answer: session 11% resetting in 3 minutes, week 64% resetting Thu 1:30 PM
const reading = () => ({ok: true, data: {
    five_hour: {utilization: 11.0, resets_at: iso(NOW + 3 * MIN)},
    seven_day: {utilization: 64.0, resets_at: iso(NOW + 2 * DAY + 4 * MIN)},
}});

// The widget reads the view as JSON (view.mjs prints it); this also drops limits.js's own vm realm from arrays
const draw = (state, cfg, now) => JSON.parse(JSON.stringify(render(L, state, cfg, now)));

function fetched(out, at = NOW) {
    const state = emptyState();
    applyFetch(L, state, out, config({}), at);
    return state;
}

test('a reading: the bar shows the session %, the amber week and the session countdown in green, as in Plasma', () => {
    const view = draw(fetched(reading()), config({}), NOW);
    assert.deepEqual(view.bar.parts, [{text: '11%', colour: GREEN}, {text: 'W 64%', colour: AMBER}]);
    assert.equal(view.bar.glyph, 'gauge');
    assert.equal(view.bar.glyphColour, AMBER);
    assert.deepEqual(view.bar.countdown, {glyph: 'alarm', text: '3m', colour: GREEN});
    assert.equal(view.verdict.title, 'Heading for the limit');
    assert.deepEqual(view.rows.map(r => [r.name, r.pct, r.colour]), [['Session', '11%', GREEN], ['Week', '64%', AMBER]]);
    assert.equal(view.status, 'Updated 1:26 PM');
    assert.equal(view.signIn, false);
});

test('colour off: numbers in the theme text colour, nothing amber', () => {
    const view = draw(fetched(reading()), config({color_enabled: false}), NOW);
    assert.deepEqual(view.bar.parts.map(p => p.colour), [null, null]);
    assert.equal(view.bar.glyphColour, null);
});

test('lost sign-in with no numbers: grey bar, lock glyph, the sign-in verdict and Sign in…', () => {
    const view = draw(fetched({ok: false, kind: 'auth', message: 'Claude Code is not signed in.', retryAfter: null}),
        config({}), NOW);
    assert.deepEqual(view.bar.parts, [{text: '--', colour: GREY}]);
    assert.equal(view.bar.glyph, 'lock');
    assert.equal(view.bar.countdown, null);
    assert.equal(view.verdict.title, 'Sign in to Claude Code');
    assert.equal(view.verdict.text, 'Claude Code is not signed in.');
    assert.equal(view.signIn, true);
});

test('a 429 with numbers in hand keeps them coloured and waits for Retry-After before the next try', () => {
    const state = fetched(reading());
    applyFetch(L, state, {ok: false, kind: 'ratelimit', message: 'Too many requests (HTTP 429).', retryAfter: 900},
        config({}), NOW + MIN);
    const view = draw(state, config({}), NOW + MIN);
    assert.equal(view.bar.parts[0].colour, GREEN);
    assert.equal(view.status, 'Updated 1:26 PM · next try 1:42 PM');
    assert.equal(wantsFetch(state, 'tick', NOW + 15 * MIN), false);
    assert.equal(wantsFetch(state, 'open', NOW + 15 * MIN), false);
    assert.equal(wantsFetch(state, 'tick', NOW + 16 * MIN), true);
});

test('run keeps the numbers in its state file and fetches again only when the 5-minute poll is due', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'claude-usage-')), 'state.json');
    let calls = 0;
    const fetcher = () => { calls += 1; return reading(); };
    run(file, 'tick', {}, NOW, fetcher);
    const later = run(file, 'tick', {}, NOW + MIN, fetcher);
    assert.equal(calls, 1);
    assert.equal(later.bar.parts[0].text, '11%');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).usage.five_hour.utilization, 11);
    run(file, 'tick', {}, NOW + 5 * MIN, fetcher);
    assert.equal(calls, 2);
});
