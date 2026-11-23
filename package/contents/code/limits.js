.pragma library
// Claude plan limits: which count, pace, colour level, countdown, bar text and the verdict.
// Ported from xixas/gnome-claude-usage limits.js (MIT, Vikas Kyatannawar): the same rules, with GLib date calls
// replaced by JS Date in local time, the menu wording moved here from extension.js so it can be tested, and one
// addition: the "budget" weekly mode (90% of the week for Monday–Friday, 10% for the weekend).
// QML loads this as a library; tests/limits.test.mjs loads it in node. Keep it to plain functions (no modules,
// no ES2021+ syntax: Qt's JS engine is older than node).

var LEVELS = ['ok', 'warn', 'hot'];
var COLOURS = ['#8ff0a4', '#f6d32d', '#ff7b63'];
var GREY = '#9a9996';

var NAMES = {five_hour: 'Session', seven_day: 'Week'};
var SUBTITLES = {five_hour: '5-hour window', seven_day: 'All models'};

var MIN = 60e3;
var HOUR = 60 * MIN;
var SESSION = 'five_hour';
var DAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
var SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Budget mode: a weekday hour counts 1.26, a weekend hour 0.35, so a week still sums to 7 days and Mon–Fri hold 90%
var WEEKDAY_WEIGHT = 0.9 * 7 / 5;
var WEEKEND_WEIGHT = 0.1 * 7 / 2;

// Problems: freedesktop icon, title, default text (from extension.js PROBLEMS)
var PROBLEMS = {
    offline: {icon: 'network-offline-symbolic', title: 'No internet connection', text: 'Retrying as soon as you\'re back online.'},
    unreachable: {icon: 'network-error-symbolic', title: 'Can\'t reach Anthropic',
        text: 'api.anthropic.com didn\'t answer. Retrying at the next refresh.'},
    auth: {icon: 'changes-prevent-symbolic', title: 'Sign in to Claude Code', text: null},
    ratelimit: {icon: 'dialog-warning-symbolic', title: 'Slowed down by Anthropic', text: null},
    server: {icon: 'dialog-warning-symbolic', title: 'Usage service problem', text: null},
    old: {icon: 'document-open-recent-symbolic', title: 'Numbers may be out of date', text: null},
};

function nameFor(key) {
    if (NAMES[key])
        return NAMES[key];
    var model = key.replace(/^seven_day_/, '').replace(/_/g, ' ');
    return model.charAt(0).toUpperCase() + model.slice(1);
}

function subtitleFor(key) {
    return SUBTITLES[key] || 'Weekly, model-specific';
}

function shortFor(key) {
    return nameFor(key).charAt(0);
}

// How the limit reads inside a sentence: "the session reset", "the Fable weekly limit"
function phraseFor(key) {
    if (key === 'five_hour')
        return 'session';
    if (key === 'seven_day')
        return 'week';
    return nameFor(key) + ' weekly';
}

function windowMs(key) {
    return key === SESSION ? 5 * HOUR : 7 * 24 * HOUR;
}

// Model-scoped weekly limits (Fable…) block only that model, and the API doesn't say which one is in use
function isModel(key) {
    return key !== SESSION && key !== 'seven_day';
}

// Only the plan limits: drops extra_usage, seven_day_oauth_apps and anything without a utilization
function isPlanLimit(key, value) {
    return /^(five_hour|seven_day\w*)$/.test(key) && key !== 'seven_day_oauth_apps' &&
        !!value && typeof value.utilization === 'number';
}

// The plan limits as {key: {utilization, resets_at}}. Model-scoped weekly limits (e.g. Fable) come only in the
// nested `limits` list: {kind: 'weekly_scoped', percent, resets_at, scope: {model: {display_name}}}.
function planLimits(data) {
    var out = {};
    var src = data || {};
    Object.keys(src).forEach(function (k) {
        if (isPlanLimit(k, src[k]))
            out[k] = src[k];
    });
    var list = Array.isArray(src.limits) ? src.limits : [];
    list.forEach(function (entry) {
        var model = entry && entry.scope && entry.scope.model ? entry.scope.model.display_name : null;
        if (!entry || entry.kind !== 'weekly_scoped' || typeof model !== 'string' || typeof entry.percent !== 'number')
            return;
        var key = 'seven_day_' + model.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (out[key] === undefined)
            out[key] = {utilization: entry.percent, resets_at: entry.resets_at || null};
    });
    return out;
}

function planLimitKeys(data) {
    return Object.keys(planLimits(data));
}

function durText(ms) {
    var mins = Math.max(0, Math.round(ms / 60e3));
    var h = Math.floor(mins / 60), d = Math.floor(h / 24);
    return d > 0 ? d + 'd ' + (h % 24) + 'h' : h > 0 ? h + 'h ' + (mins % 60) + 'm' : mins + 'm';
}

function pad2(n) {
    return (n < 10 ? '0' : '') + n;
}

// '1:30 PM' today, else 'Thu 1:30 PM' (GLib '%-I:%M %p' / '%a %-I:%M %p'); nowMs only for tests
function clockText(ms, nowMs) {
    var when = new Date(ms), now = new Date(nowMs === undefined ? Date.now() : nowMs);
    var h = when.getHours() % 12 || 12;
    var text = h + ':' + pad2(when.getMinutes()) + ' ' + (when.getHours() < 12 ? 'AM' : 'PM');
    var sameDay = when.getFullYear() === now.getFullYear() && when.getMonth() === now.getMonth() &&
        when.getDate() === now.getDate();
    return sameDay ? text : SHORT_DAYS[when.getDay()] + ' ' + text;
}

// ---- Working time: weekly pace counts only these, so nights and weekends don't dilute it ----

// {kind: 'work', days: {1..7: true} (ISO, Mon = 1), start, end, dayMs}, {kind: 'budget', dayMs}, or null for
// calendar time. dayMs is "one working day" in the schedule's own units (it decides how close is "soon").
function scheduleOf(settings) {
    var mode = settings.get_string('pace-hours');
    if (mode === 'budget')
        return {kind: 'budget', dayMs: 24 * HOUR * WEEKDAY_WEIGHT};
    if (mode !== 'work')
        return null;
    var days = {}, any = false;
    settings.get_strv('work-days').forEach(function (d) {
        var i = DAY_NAMES.indexOf(d) + 1;
        if (i > 0) {
            days[i] = true;
            any = true;
        }
    });
    var start = settings.get_int('work-start'), end = settings.get_int('work-end');
    if (!any || end <= start)
        return null;
    return {kind: 'work', days: days, start: start, end: end, dayMs: (end - start) * HOUR};
}

function midnight(ms) {
    var t = new Date(ms);
    return new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, 0, 0, 0);
}

function isoDay(date) {
    return date.getDay() || 7;
}

// Each working stretch [from, to, weight] in ms that overlaps [fromMs, toMs), in order
function workSpans(fromMs, toMs, sched) {
    var out = [];
    for (var day = midnight(fromMs); day.getTime() < toMs; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
        var s, e, w;
        if (sched.kind === 'budget') {
            s = Math.max(day.getTime(), fromMs);
            e = Math.min(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime(), toMs);
            w = isoDay(day) >= 6 ? WEEKEND_WEIGHT : WEEKDAY_WEIGHT;
        } else {
            if (!sched.days[isoDay(day)])
                continue;
            s = Math.max(new Date(day.getFullYear(), day.getMonth(), day.getDate(), sched.start).getTime(), fromMs);
            e = Math.min(new Date(day.getFullYear(), day.getMonth(), day.getDate(), sched.end).getTime(), toMs);
            w = 1;
        }
        if (e > s)
            out.push([s, e, w]);
    }
    return out;
}

function workMs(fromMs, toMs, sched) {
    if (!sched)
        return Math.max(0, toMs - fromMs);
    var total = 0;
    workSpans(fromMs, toMs, sched).forEach(function (p) {
        total += (p[1] - p[0]) * p[2];
    });
    return total;
}

// The wall-clock moment `amount` of working time after fromMs, or null if that falls at or after limitMs
function advance(fromMs, amount, limitMs, sched) {
    if (!sched)
        return fromMs + amount < limitMs ? fromMs + amount : null;
    var spans = workSpans(fromMs, limitMs, sched);
    for (var i = 0; i < spans.length; i++) {
        var s = spans[i][0], e = spans[i][1], w = spans[i][2];
        if ((e - s) * w > amount)
            return s + amount / w;
        amount -= (e - s) * w;
    }
    return null;
}

// ---- Per-limit verdict ----

// %/ms over the last 30 minutes of session samples [{t, used}], ignoring anything before a reset (a drop)
function recentRate(history, used, nowMs) {
    var recent = (history || []).filter(function (s) { return nowMs - s.t <= 30 * MIN; });
    var drop = -1;
    for (var i = 1; i < recent.length; i++) {
        if (recent[i].used < recent[i - 1].used)
            drop = i;
    }
    if (drop > 0)
        recent = recent.slice(drop);
    var first = recent[0];
    if (!first || nowMs - first.t < 10 * MIN || used <= first.used)
        return 0;
    return (used - first.used) / (nowMs - first.t);
}

function assign(target, src) {
    Object.keys(src).forEach(function (k) { target[k] = src[k]; });
    return target;
}

// One limit: % used, reset, projected % at reset (pace), when it runs out before the reset (outMs),
// level (0 green · 1 amber · 2 red), pillLevel (what it may do to the whole indicator) and why (reason).
// Pace and run-out are worked out as of opts.asOf, when `used` was measured, so they hold still between
// fetches; nowMs only decides whether a reset has passed and how close things are.
function analyse(key, value, nowMs, opts) {
    var asOf = Math.min(opts.asOf === undefined || opts.asOf === null ? nowMs : opts.asOf, nowMs);
    var used = value.utilization;
    var info = {key: key, used: used, pct: Math.round(used), resetMs: null, pace: null, outMs: null,
        level: 0, pillLevel: 0, reason: 'fine', stale: false, recent: false};
    var parsed = value.resets_at ? Date.parse(value.resets_at) : NaN;
    if (!isNaN(parsed))
        info.resetMs = parsed;

    if (info.resetMs !== null && info.resetMs <= nowMs) {
        // The window rolled over since the last fetch: it's empty now, whatever the old number said
        return assign(info, {used: 0, pct: 0, stale: true, reason: 'reset', resetMs: null});
    }

    var sched;
    if (info.resetMs !== null) {
        var window = windowMs(key);
        sched = key === SESSION ? null : opts.schedule;
        var start = info.resetMs - window;
        var total = workMs(start, info.resetMs, sched);
        if (sched && total <= 0) {
            sched = null;
            total = window;
        }
        // Floored at 10% of the window, so an early burst projects cautiously instead of not at all
        var elapsed = Math.max(workMs(start, asOf, sched), total * 0.1);
        info.pace = used * total / elapsed;
        if (used > 0 && used < 100)
            info.outMs = advance(asOf, (100 - used) * elapsed / used, info.resetMs, sched);
        if (key === SESSION && used < 100) {
            var rate = recentRate(opts.history, used, asOf);
            var out = rate > 0 ? asOf + (100 - used) / rate : null;
            if (out !== null && out < info.resetMs && (info.outMs === null || out < info.outMs))
                assign(info, {outMs: out, recent: true});
        }
    }

    // Weekly limits measure time in working hours: with none left before the reset there's nothing to act on
    sched = key === SESSION ? null : opts.schedule;
    var left = info.resetMs === null ? Infinity : workMs(nowMs, info.resetMs, sched);
    // "Close" = within an hour for the session, a working day for weekly limits; a quarter more once red, so it doesn't flap
    var soon = (key === SESSION ? HOUR : sched ? sched.dayMs : 24 * HOUR) * (opts.wasRed && opts.wasRed[key] ? 1.25 : 1);
    if (used >= 100)
        assign(info, {level: 2, reason: 'blocked'});
    else if (left === 0)
        assign(info, {reason: 'off'});
    else if (100 - used <= 2 && left > 30 * MIN)
        assign(info, {level: 2, reason: 'almost'});
    // The run-out projected at the last fetch has already passed: it may be used up by now — refetch to know
    else if (info.outMs !== null && info.outMs <= nowMs)
        assign(info, {level: 2, reason: 'lapsed'});
    // Red only when the run-out is close (or nearly everything is used): a slight overshoot hours away is amber
    else if (info.outMs !== null && (workMs(nowMs, info.outMs, sched) <= soon || used >= 90))
        assign(info, {level: 2, reason: 'out'});
    else if (info.outMs !== null)
        assign(info, {level: 1, reason: 'heading'});
    else if (info.pace !== null && info.pace >= opts.amberAt)
        assign(info, {level: 1, reason: 'close'});
    info.pillLevel = isModel(key) && !opts.modelRed ? Math.min(info.level, 1) : info.level;
    return info;
}

// When a red limit stops you: now if it's used up, else when it runs out
function blockAt(info, nowMs) {
    return info.reason === 'out' ? info.outMs : nowMs;
}

// Everything the panel needs from one API response + the current settings:
// limits (all, session → week → models, for the popup), top (the limit that sets the colour and verdict),
// parts ([{text, level}] for the panel text), text (plain label), cd ({kind: 'reset' | 'out', ms, level} or null)
// and refetch (a window rolled over, or a run-out passed, since the fetch). history: recent session samples
// [{t, used}]; wasRed: {key: true} for keys red last time (they stay red a little longer, so the colour doesn't
// flap); asOf: when `data` was fetched (pace and run-out are judged at that moment).
function summarise(data, settings, now, history, wasRed, asOf) {
    if (now === undefined)
        now = Date.now();
    var opts = {
        schedule: scheduleOf(settings),
        amberAt: settings.get_int('amber-at'),
        modelRed: settings.get_string('model-colour') === 'red',
        history: history || [],
        wasRed: wasRed || {},
        asOf: asOf === undefined ? now : asOf,
    };
    var rank = function (k) { return k === SESSION ? 0 : k === 'seven_day' ? 1 : 2; };
    var pl = planLimits(data);
    var limits = Object.keys(pl)
        .map(function (k) { return analyse(k, pl[k], now, opts); })
        .sort(function (a, b) { return rank(a.key) - rank(b.key); });

    // A nearly used-up weekly limit with no working time left stays visible (amber text, icon green):
    // you can't act on it at work, but weekend use would hit it
    var offWatch = function (i) { return i.reason === 'off' && i.used >= 90; };

    // Worst pill level wins; among equals the one that stops you first, then session → week → models.
    // With everything green, an offWatch limit sets the verdict, so it matches the amber number in the bar.
    var top = limits.length ? limits.reduce(function (a, b) {
        if (b.pillLevel !== a.pillLevel)
            return b.pillLevel > a.pillLevel ? b : a;
        if (b.pillLevel === 0 && offWatch(b) && !offWatch(a))
            return b;
        return a.level === 2 && b.level === 2 && blockAt(b, now) < blockAt(a, now) ? b : a;
    }, limits[0]) : null;

    var left = settings.get_string('number-mode') === 'left';
    var num = function (i) { return (left ? 100 - i.pct : i.pct) + '%'; };
    var always = settings.get_string('show-limits') === 'always';
    var parts = limits
        .filter(function (i) { return i.key === SESSION || always || i.level > 0 || offWatch(i); })
        .map(function (i) {
            return {
                text: (i.key === SESSION ? '' : shortFor(i.key) + ' ') + num(i) + (i.stale ? ' ↻' : ''),
                level: offWatch(i) ? 1 : i.level,
            };
        });

    // Countdown: the red limit that stops you first, otherwise the session's reset
    var reds = limits.filter(function (i) { return i.pillLevel === 2; })
        .sort(function (a, b) { return blockAt(a, now) - blockAt(b, now); });
    var session = null;
    limits.forEach(function (i) { if (i.key === SESSION) session = i; });
    var mode = settings.get_string('countdown-mode');
    var cd = null;
    if (mode !== 'never' && (mode === 'always' || (top ? top.pillLevel : 0) > 0)) {
        var target = reds[0] || session;
        if (target && target.reason === 'out')
            cd = {kind: 'out', ms: target.outMs, level: target.pillLevel};
        else if (target && target.resetMs !== null)
            cd = {kind: 'reset', ms: target.resetMs, level: target.pillLevel};
    }
    var refetch = limits.some(function (i) { return i.stale || i.reason === 'lapsed'; });
    return {limits: limits, top: top, parts: parts,
        text: parts.map(function (p) { return p.text; }).join(' · '), cd: cd, refetch: refetch};
}

function escapeText(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The panel text as rich text, each number in its own colour (Pango markup in the GNOME original)
function labelMarkup(parts, colour) {
    return parts.map(function (p) {
        var text = escapeText(p.text);
        return colour ? '<font color="' + COLOURS[p.level] + '">' + text + '</font>' : text;
    }).join(' · ');
}

function countdownText(cd, settings, nowMs) {
    var now = nowMs === undefined ? Date.now() : nowMs;
    return settings.get_string('time-style') === 'clock' ? clockText(cd.ms, now) : durText(cd.ms - now).replace(' ', '');
}

// The popup's verdict for the top limit: [title, text] (from extension.js _renderVerdict)
function verdict(top, nowMs, retryAt) {
    var now = nowMs === undefined ? Date.now() : nowMs;
    var what = phraseFor(top.key);
    var back = top.resetMs !== null ? ' It resets ' + clockText(top.resetMs, now) + '.' : '';
    var check = retryAt ? 'Next check ' + clockText(retryAt, now) + '.' : 'Checking now.';
    switch (top.reason) {
    case 'blocked': return ['Limit reached', 'The ' + what + ' limit is used up.' + back];
    case 'almost': return ['Almost used up', (100 - top.pct) + '% of the ' + what + ' limit left.' + back];
    case 'out': return ['Running out', 'At ' + (top.recent ? 'your rate over the last half hour' : 'this pace') + ' the ' +
        what + ' limit runs out around ' + clockText(top.outMs, now) + ', ' + durText(top.resetMs - top.outMs) +
        ' before it resets.'];
    case 'heading': return ['Heading for the limit', 'At this pace the ' + what + ' limit runs out around ' +
        clockText(top.outMs, now) + ', before it resets ' + clockText(top.resetMs, now) + '.'];
    case 'close': return ['Cutting it close', 'At this pace the ' + what + ' limit ends its window at about ' +
        Math.round(top.pace) + '%.'];
    case 'lapsed': return ['May have run out', 'At the last reading the ' + what + ' limit was due to run out around ' +
        clockText(top.outMs, now) + '. ' + check];
    case 'reset': return ['Just reset', 'The ' + what + ' window rolled over. ' + check];
    case 'off': return ['Nothing to do', top.pct + '% of the ' + what + ' limit used, and no working hours left before it resets ' +
        clockText(top.resetMs, now) + '.'];
    default: return ['On track', top.pace !== null ? 'You should reach the ' + what + ' reset with room to spare.'
        : 'Nothing is close to a limit.'];
    }
}

// The line under each limit in the popup
function rowText(info, settings, nowMs, problem) {
    var now = nowMs === undefined ? Date.now() : nowMs;
    var parts = [];
    var sched = scheduleOf(settings);
    if (info.stale)
        parts.push('just reset · refreshing');
    if (info.resetMs !== null)
        parts.push('resets ' + clockText(info.resetMs, now), 'in ' + durText(info.resetMs - now));
    if (info.pace !== null && !problem) {
        var note = '';
        if (sched && info.key !== 'five_hour')
            note = sched.kind === 'budget' ? ' (90/10 budget)' : ' (work hours)';
        parts.push('pace ≈ ' + Math.round(info.pace) + '%' + note);
    }
    return parts.join(' · ');
}

// Settings object over a plain map of config values, in the shape the rules read (GSettings' getters)
function settingsFrom(values) {
    return {
        get_string: function (k) { return values[k]; },
        get_int: function (k) { return values[k]; },
        get_strv: function (k) { return values[k]; },
        get_boolean: function (k) { return values[k]; },
    };
}
