// Claude Usage for KDE Plasma: fetching, scheduling, problems and everything the views draw.
// The rules are in ../code/limits.js (ported from xixas/gnome-claude-usage); this file mirrors its extension.js:
// _refresh (fetch, history, back-off), _render (problem, summary, refetch) and the countdown.
import QtQuick
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasma5support as P5Support
import org.kde.kirigami as Kirigami
import "../code/limits.js" as Limits

PlasmoidItem {
    id: root

    readonly property int maxBackoffSeconds: 3600
    readonly property int menuRefreshAfterMs: 60000
    readonly property int historyMs: 45 * 60000
    readonly property string fetchScript: decodeURIComponent(Qt.resolvedUrl("../code/fetch.py").toString().replace("file://", ""))

    // State (extension.js: _data, _problem, _fetchedAt, _history, _wasRed, _backoff, _lastTry, _busy)
    property var usage: null
    property var problem: null
    property real fetchedAt: 0
    property var history: []
    property var wasRed: ({})
    property int backoff: 1
    property real lastTry: 0
    property bool busy: false
    property real staleTried: -1
    property real now: Date.now()

    // What the views draw (set by render())
    property var summary: null
    property var shownProblem: null
    property string panelText: "…"
    property int panelLevel: -1          // -1 grey (not live), 0 green, 1 amber, 2 red
    property string cdText: ""
    property string cdKind: ""
    property int cdLevel: 0
    property string verdictTitle: ""
    property string verdictText: ""
    property int verdictLevel: -1
    property string verdictIcon: ""
    property var rows: []
    property string statusText: "No data yet"
    property bool showSignIn: false

    readonly property var cfg: Plasmoid.configuration
    readonly property bool colourOn: cfg.colorEnabled

    function settings() {
        return Limits.settingsFrom({
            "pace-hours": cfg.paceHours, "work-days": cfg.workDays, "work-start": cfg.workStart,
            "work-end": cfg.workEnd, "amber-at": cfg.amberAt, "show-limits": cfg.showLimits,
            "model-colour": cfg.modelColour, "number-mode": cfg.numberMode, "countdown-mode": cfg.countdownMode,
            "time-style": cfg.timeStyle, "color-enabled": cfg.colorEnabled,
        });
    }

    function levelColour(level) {
        if (level < 0 || !colourOn)
            return level < 0 ? Limits.GREY : Kirigami.Theme.textColor;
        return Limits.COLOURS[level];
    }

    function intervalSeconds() {
        return Math.max(1, cfg.refreshMinutes) * 60;
    }

    // ---- fetching --------------------------------------------------------------------------------------------------
    P5Support.DataSource {
        id: exec
        engine: "executable"
        connectedSources: []
        onNewData: (source, data) => {
            disconnectSource(source);
            if (source === root.fetchCommand())
                root.handleFetch(data.stdout || "");
        }
    }

    function fetchCommand() {
        return "python3 -I '" + fetchScript.replace(/'/g, "'\\''") + "'";
    }

    function refresh() {
        if (busy)
            return;
        busy = true;
        lastTry = Date.now();
        exec.connectSource(fetchCommand());
    }

    function handleFetch(stdout) {
        busy = false;
        var out = null;
        try {
            out = JSON.parse(stdout);
        } catch (e) {
            out = {ok: false, kind: "server", message: "The usage helper gave no answer (is python3 installed?).", retryAfter: null};
        }
        var next = intervalSeconds();
        if (out.ok && Limits.planLimitKeys(out.data).length) {
            usage = out.data;
            fetchedAt = Date.now();
            var five = Limits.planLimits(usage).five_hour;
            if (five && typeof five.utilization === "number") {
                var t = Date.now();
                history = history.filter(h => t - h.t < historyMs).concat([{t: t, used: five.utilization}]);
            }
            backoff = 1;
            problem = null;
            var saved = Limits.planLimits(usage);
            saved._at = fetchedAt;
            cfg.lastUsage = JSON.stringify(saved);
        } else {
            var err = out.ok ? {kind: "server", message: "Unexpected response — the unofficial usage endpoint may have changed."} : out;
            if (err.kind === "ratelimit") {
                backoff = Math.min(backoff * 2, maxBackoffSeconds / next);
                next = Math.min(err.retryAfter || next * backoff, maxBackoffSeconds);
            }
            problem = {kind: err.kind, message: err.message, retryAt: Date.now() + next * 1000};
        }
        render();
        pollTimer.interval = next * 1000;
        pollTimer.restart();
    }

    function signIn() {
        exec.connectSource("konsole -e sh -lc 'claude auth login --claudeai'");
        problem = null;
        Qt.callLater(refresh);
    }

    // ---- rendering ---------------------------------------------------------------------------------------------------
    function render() {
        now = Date.now();
        var s = settings();
        // A 429 with numbers in hand isn't worth alarming about; everything else greys the panel
        var p = problem && !(problem.kind === "ratelimit" && usage) ? problem : null;
        if (!p && fetchedAt && now - fetchedAt > 3 * intervalSeconds() * 1000)
            p = {kind: "old", message: "These numbers are from " + Limits.clockText(fetchedAt, now) + "."};
        shownProblem = p;
        var sum = usage ? Limits.summarise(usage, s, now, history, wasRed, fetchedAt || now) : null;
        summary = sum;
        var red = {};
        if (sum)
            sum.limits.forEach(i => { if (i.level === 2) red[i.key] = true; });
        wasRed = red;
        // A window rolled over since the last fetch: fetch now — once per fetched result, at most once a minute,
        // never while Anthropic has asked us to back off
        if (sum && sum.refetch && staleTried !== fetchedAt && !busy && now - lastTry > menuRefreshAfterMs &&
                !(problem && problem.kind === "ratelimit")) {
            staleTried = fetchedAt;
            Qt.callLater(refresh);
        }

        // Panel
        if (sum) {
            panelText = Limits.labelMarkup(sum.parts, !p && colourOn);
            panelLevel = p ? -1 : (sum.top ? sum.top.pillLevel : 0);
        } else {
            panelText = problem ? "--" : "…";
            panelLevel = -1;
        }
        var cd = p || !sum ? null : sum.cd;
        cdKind = cd ? cd.kind : "";
        cdLevel = cd ? cd.level : 0;
        cdText = cd ? Limits.countdownText(cd, s, now) : "";

        // Popup rows
        var left = cfg.numberMode === "left";
        rows = sum ? sum.limits.map(i => ({
            key: i.key, name: Limits.nameFor(i.key), subtitle: Limits.subtitleFor(i.key),
            pct: left ? (100 - i.pct) + "% left" : i.pct + "%", fill: Math.min(100, Math.max(0, i.pct)) / 100,
            level: p ? -1 : i.level, sub: Limits.rowText(i, s, now, p),
        })) : [];

        // Verdict
        if (p) {
            var info = Limits.PROBLEMS[p.kind] || Limits.PROBLEMS.server;
            verdictTitle = info.title;
            verdictText = info.text || p.message || "";
            verdictLevel = -1;
            verdictIcon = info.icon;
        } else if (sum && sum.top) {
            var v = Limits.verdict(sum.top, now, problem && problem.kind === "ratelimit" ? problem.retryAt : null);
            verdictTitle = v[0];
            verdictText = v[1];
            verdictLevel = sum.top.pillLevel;
            verdictIcon = "";
        } else {
            verdictTitle = "";
            verdictText = "";
            verdictIcon = "";
        }

        var st = fetchedAt ? (p ? "Last updated " : "Updated ") + Limits.clockText(fetchedAt, now) : "No data yet";
        if (problem && problem.kind === "ratelimit")
            st += " · next try " + Limits.clockText(problem.retryAt, now);
        statusText = st;
        showSignIn = !!p && p.kind === "auth";
    }

    Timer {
        id: pollTimer
        repeat: false
        onTriggered: root.refresh()
    }

    // Re-judge every 30 s: countdowns move and "soon" draws closer even when the numbers don't
    Timer {
        interval: 30000
        repeat: true
        running: true
        onTriggered: root.render()
    }

    Connections {
        target: Plasmoid.configuration
        function onValueChanged(key, value) {
            if (key === "refreshMinutes") {
                pollTimer.interval = root.intervalSeconds() * 1000;
                pollTimer.restart();
            }
            if (key !== "lastUsage")
                root.render();
        }
    }

    // Fresh when you look: opening the popup refreshes if the last try is over a minute old
    onExpandedChanged: {
        if (expanded && !(problem && problem.kind === "ratelimit") && Date.now() - lastTry > menuRefreshAfterMs)
            refresh();
    }

    Component.onCompleted: {
        // Show the last numbers (grey until the first fetch says they're current)
        try {
            var saved = cfg.lastUsage ? JSON.parse(cfg.lastUsage) : null;
            if (saved && saved._at) {
                fetchedAt = saved._at;
                delete saved._at;
                usage = saved;
            }
        } catch (e) {
            usage = null;
        }
        render();
        refresh();
    }

    preferredRepresentation: compactRepresentation
    // On the desktop or in a big window, show the popup's content directly
    switchWidth: Kirigami.Units.gridUnit * 16
    switchHeight: Kirigami.Units.gridUnit * 12
    compactRepresentation: CompactView {}
    fullRepresentation: FullView {}

    toolTipMainText: shownProblem ? verdictTitle : "Claude usage"
    toolTipSubText: (summary ? summary.text + (cdText ? " · " + (cdKind === "out" ? "runs out in " : "resets in ") + cdText : "") + "\n" : "") + statusText
    Plasmoid.icon: Qt.resolvedUrl("../images/claude-usage.svg")
}
