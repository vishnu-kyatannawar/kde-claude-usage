// Claude Usage for Noctalia: what main.qml does for Plasma (fetch, history, back-off, problems, render), as a
// command the Luau entries run, so the Noctalia bar shows the same numbers, colours and verdicts.
//
//   node view.mjs STATE_FILE tick|open|refresh SETTINGS_JSON   → one line of JSON: the view to draw
//
// The rules stay in limits.js and the fetching in fetch.py, both loaded from code/ beside this file (the installed
// plugin) or from the Plasma package (a source checkout). STATE_FILE keeps the last numbers, the session samples and
// the schedule between runs; like the Plasma widget's lastUsage it never holds the token.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const CODE = [join(HERE, 'code'), join(HERE, '..', '..', 'package', 'contents', 'code')];

const MAX_BACKOFF_SECONDS = 3600;
const MENU_REFRESH_AFTER_MS = 60000;
const HISTORY_MS = 45 * 60000;

// Settings as the plugin declares them (snake_case) → the keys limits.js reads; defaults match config/main.xml
const DEFAULTS = {
    number_mode: 'used', color_enabled: true, show_limits: 'auto', pace_hours: 'work',
    work_days: ['mon', 'tue', 'wed', 'thu', 'fri'], work_start: 9, work_end: 19, amber_at: 95,
    model_colour: 'amber', countdown_mode: 'always', time_style: 'remaining', refresh_minutes: 5,
};

// Tabler glyphs for limits.js PROBLEMS (which name freedesktop icons)
const PROBLEM_GLYPHS = {
    offline: 'wifi-off', unreachable: 'cloud-off', auth: 'lock', ratelimit: 'alert-triangle',
    server: 'alert-triangle', old: 'clock-exclamation',
};

function codeFile(name) {
    const dir = CODE.find(d => existsSync(join(d, name)));
    if (!dir)
        throw new Error(name + ' not found beside view.mjs');
    return join(dir, name);
}

// limits.js is a QML JavaScript library: its ".pragma library" line is not JavaScript, so it is dropped
export function loadLimits() {
    const file = codeFile('limits.js');
    const ctx = vm.createContext({});
    vm.runInContext(readFileSync(file, 'utf8').replace(/^\.pragma library\s*$/m, ''), ctx, {filename: file});
    return ctx;
}

export function config(values) {
    const out = {};
    Object.keys(DEFAULTS).forEach(k => {
        const v = values ? values[k] : undefined;
        out[k] = v === undefined || v === null ? DEFAULTS[k] : v;
    });
    return out;
}

function settingsOf(L, cfg) {
    return L.settingsFrom({
        'pace-hours': cfg.pace_hours, 'work-days': cfg.work_days, 'work-start': cfg.work_start,
        'work-end': cfg.work_end, 'amber-at': cfg.amber_at, 'show-limits': cfg.show_limits,
        'model-colour': cfg.model_colour, 'number-mode': cfg.number_mode, 'countdown-mode': cfg.countdown_mode,
        'time-style': cfg.time_style, 'color-enabled': cfg.color_enabled,
    });
}

function intervalSeconds(cfg) {
    return Math.max(1, cfg.refresh_minutes) * 60;
}

export function emptyState() {
    return {usage: null, fetchedAt: 0, history: [], wasRed: {}, backoff: 1, lastTry: 0, problem: null,
        staleTried: -1, nextTry: 0};
}

// Whether this run should fetch. tick: the poll is due. open: the popup opened, and the last try is over a minute
// old (never while Anthropic asked us to back off). refresh: the Refresh button, always.
export function wantsFetch(state, reason, now) {
    if (reason === 'refresh')
        return true;
    const backingOff = !!state.problem && state.problem.kind === 'ratelimit';
    if (reason === 'open')
        return !backingOff && now - state.lastTry > MENU_REFRESH_AFTER_MS;
    return now >= state.nextTry;
}

// One fetch.py answer into the state (main.qml handleFetch)
export function applyFetch(L, state, out, cfg, now) {
    state.lastTry = now;
    let next = intervalSeconds(cfg);
    if (out && out.ok && L.planLimitKeys(out.data).length) {
        state.usage = L.planLimits(out.data);
        state.fetchedAt = now;
        const five = state.usage.five_hour;
        if (five && typeof five.utilization === 'number')
            state.history = state.history.filter(h => now - h.t < HISTORY_MS).concat([{t: now, used: five.utilization}]);
        state.backoff = 1;
        state.problem = null;
    } else {
        const err = out && !out.ok ? out
            : {kind: 'server', message: 'Unexpected response — the unofficial usage endpoint may have changed.'};
        if (err.kind === 'ratelimit') {
            state.backoff = Math.min(state.backoff * 2, MAX_BACKOFF_SECONDS / next);
            next = Math.min(err.retryAfter || next * state.backoff, MAX_BACKOFF_SECONDS);
        }
        state.problem = {kind: err.kind, message: err.message, retryAt: now + next * 1000};
    }
    state.nextTry = now + next * 1000;
}

// Everything the bar, tooltip and popup draw (main.qml render). Colours are #rrggbb, or null for the theme's text
// colour. refetch: a window rolled over or a run-out passed since the fetch, so fetch now (once per fetched result,
// at most once a minute, never while backing off).
export function render(L, state, cfg, now) {
    const s = settingsOf(L, cfg);
    const colourOn = !!cfg.color_enabled;
    const levelColour = level => level < 0 ? L.GREY : colourOn ? L.COLOURS[level] : null;
    const problem = state.problem;
    const ratelimited = !!problem && problem.kind === 'ratelimit';
    // A 429 with numbers in hand isn't worth alarming about; everything else greys the bar
    let p = problem && !(ratelimited && state.usage) ? problem : null;
    if (!p && state.fetchedAt && now - state.fetchedAt > 3 * intervalSeconds(cfg) * 1000)
        p = {kind: 'old', message: 'These numbers are from ' + L.clockText(state.fetchedAt, now) + '.'};
    const sum = state.usage ? L.summarise(state.usage, s, now, state.history, state.wasRed, state.fetchedAt || now) : null;
    const red = {};
    if (sum)
        sum.limits.forEach(i => { if (i.level === 2) red[i.key] = true; });
    state.wasRed = red;
    let refetch = false;
    if (sum && sum.refetch && state.staleTried !== state.fetchedAt && now - state.lastTry > MENU_REFRESH_AFTER_MS &&
            !ratelimited) {
        state.staleTried = state.fetchedAt;
        refetch = true;
    }

    const level = p || !sum ? -1 : (sum.top ? sum.top.pillLevel : 0);
    const textColour = level < 0 ? L.GREY : null;
    const parts = sum ? sum.parts.map(part => ({text: part.text, colour: !p && colourOn ? L.COLOURS[part.level] : textColour}))
        : [{text: problem ? '--' : '…', colour: L.GREY}];
    const cd = p || !sum ? null : sum.cd;
    const cdText = cd ? L.countdownText(cd, s, now) : '';

    const left = cfg.number_mode === 'left';
    const rows = sum ? sum.limits.map(i => ({
        key: i.key, name: L.nameFor(i.key), subtitle: L.subtitleFor(i.key),
        pct: left ? (100 - i.pct) + '% left' : i.pct + '%', fill: Math.min(100, Math.max(0, i.pct)) / 100,
        colour: p ? L.GREY : levelColour(i.level), sub: L.rowText(i, s, now, p),
    })) : [];

    let verdict = null;
    if (p) {
        const info = L.PROBLEMS[p.kind] || L.PROBLEMS.server;
        verdict = {title: info.title, text: info.text || p.message || '', colour: null, glyph: PROBLEM_GLYPHS[p.kind] || 'alert-triangle'};
    } else if (sum && sum.top) {
        const v = L.verdict(sum.top, now, ratelimited ? problem.retryAt : null);
        verdict = {title: v[0], text: v[1], colour: levelColour(sum.top.pillLevel), glyph: null};
    }

    let status = state.fetchedAt ? (p ? 'Last updated ' : 'Updated ') + L.clockText(state.fetchedAt, now) : 'No data yet';
    if (ratelimited)
        status += ' · next try ' + L.clockText(problem.retryAt, now);
    const tipLine = sum ? sum.text + (cdText ? ' · ' + (cd.kind === 'out' ? 'runs out in ' : 'resets in ') + cdText : '') : '';

    return {
        bar: {
            glyph: p ? PROBLEM_GLYPHS[p.kind] || 'alert-triangle' : 'gauge',
            glyphColour: levelColour(level),
            textColour: textColour,
            parts: parts,
            countdown: cd ? {glyph: cd.kind === 'out' ? 'hourglass-high' : 'alarm', text: cdText, colour: levelColour(cd.level)} : null,
        },
        tooltip: [p ? verdict.title : 'Claude usage', tipLine, status].filter(Boolean).join('\n'),
        verdict: verdict,
        rows: rows,
        status: status,
        problem: !!p,
        signIn: !!p && p.kind === 'auth',
        refetch: refetch,
    };
}

function runFetch() {
    try {
        const stdout = execFileSync('python3', ['-I', codeFile('fetch.py')], {encoding: 'utf8', timeout: 40000});
        return JSON.parse(stdout);
    } catch (e) {
        return {ok: false, kind: 'server', message: 'The usage helper gave no answer (is python3 installed?).', retryAfter: null};
    }
}

function readState(file) {
    try {
        return Object.assign(emptyState(), JSON.parse(readFileSync(file, 'utf8')));
    } catch (e) {
        return emptyState();
    }
}

function writeState(file, state) {
    mkdirSync(dirname(file), {recursive: true, mode: 0o700});
    writeFileSync(file + '.tmp', JSON.stringify(state), {mode: 0o600});
    renameSync(file + '.tmp', file);
}

export function run(stateFile, reason, values, now, fetcher) {
    const L = loadLimits();
    const cfg = config(values);
    const state = readState(stateFile);
    let fetched = false;
    if (wantsFetch(state, reason, now)) {
        applyFetch(L, state, fetcher(), cfg, now);
        fetched = true;
    }
    let view = render(L, state, cfg, now);
    if (view.refetch && !fetched) {
        applyFetch(L, state, fetcher(), cfg, now);
        view = render(L, state, cfg, now);
    }
    writeState(stateFile, state);
    view.nextTry = state.nextTry;
    return view;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const [stateFile, reason, settings] = process.argv.slice(2);
    let values = {};
    try {
        values = JSON.parse(settings || '{}');
    } catch (e) {
        values = {};
    }
    process.stdout.write(JSON.stringify(run(stateFile, reason || 'tick', values, Date.now(), runFetch)) + '\n');
}
