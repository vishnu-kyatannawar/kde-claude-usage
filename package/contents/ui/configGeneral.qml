// Settings: the same choices as gnome-claude-usage's prefs.js, plus the 90/10 weekly budget.
import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.kcmutils as KCM

KCM.SimpleKCM {
    id: page

    property string cfg_numberMode
    property alias cfg_colorEnabled: colourBox.checked
    property string cfg_showLimits
    property string cfg_paceHours
    property var cfg_workDays: []
    property alias cfg_workStart: startBox.value
    property alias cfg_workEnd: endBox.value
    property alias cfg_amberAt: amberBox.value
    property string cfg_modelColour
    property string cfg_countdownMode
    property string cfg_timeStyle
    property alias cfg_refreshMinutes: refreshBox.value
    property string cfg_lastUsage

    // Defaults the config dialog passes in (unused here, declared so it doesn't warn)
    property string cfg_numberModeDefault
    property bool cfg_colorEnabledDefault
    property string cfg_showLimitsDefault
    property string cfg_paceHoursDefault
    property var cfg_workDaysDefault
    property int cfg_workStartDefault
    property int cfg_workEndDefault
    property int cfg_amberAtDefault
    property string cfg_modelColourDefault
    property string cfg_countdownModeDefault
    property string cfg_timeStyleDefault
    property int cfg_refreshMinutesDefault
    property string cfg_lastUsageDefault

    component Choice: QQC2.ComboBox {
        id: box
        property string current
        signal picked(string value)
        textRole: "text"
        valueRole: "value"
        currentIndex: Math.max(0, indexOfValue(current))
        onActivated: picked(currentValue)
    }

    Kirigami.FormLayout {
        Choice {
            Kirigami.FormData.label: "Show:"
            model: [{text: "Percent used", value: "used"}, {text: "Percent left", value: "left"}]
            current: page.cfg_numberMode
            onPicked: v => page.cfg_numberMode = v
        }
        QQC2.CheckBox {
            id: colourBox
            text: "Colour by pace (green / amber / red)"
        }
        Choice {
            Kirigami.FormData.label: "Week and model limits in the panel:"
            model: [{text: "Only when amber or red", value: "auto"}, {text: "Always", value: "always"}]
            current: page.cfg_showLimits
            onPicked: v => page.cfg_showLimits = v
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: "Weekly pace"
        }
        Choice {
            Kirigami.FormData.label: "Count:"
            model: [{text: "Working hours only", value: "work"}, {text: "All hours", value: "all"},
                {text: "90/10 budget: Mon–Fri 90%, weekend 10%", value: "budget"}]
            current: page.cfg_paceHours
            onPicked: v => page.cfg_paceHours = v
        }
        RowLayout {
            Kirigami.FormData.label: "Working days:"
            enabled: page.cfg_paceHours === "work"
            Repeater {
                model: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
                delegate: QQC2.CheckBox {
                    required property string modelData
                    text: modelData.charAt(0).toUpperCase() + modelData.slice(1)
                    checked: page.cfg_workDays.indexOf(modelData) >= 0
                    onToggled: {
                        var days = page.cfg_workDays.filter(d => d !== modelData);
                        if (checked)
                            days.push(modelData);
                        var order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
                        page.cfg_workDays = order.filter(d => days.indexOf(d) >= 0);
                    }
                }
            }
        }
        RowLayout {
            Kirigami.FormData.label: "Working hours:"
            enabled: page.cfg_paceHours === "work"
            QQC2.SpinBox {
                id: startBox
                from: 0
                to: 23
            }
            QQC2.Label { text: "to" }
            QQC2.SpinBox {
                id: endBox
                from: 1
                to: 24
            }
        }
        QQC2.SpinBox {
            id: amberBox
            Kirigami.FormData.label: "Amber when a limit ends its window at or above (%):"
            from: 50
            to: 100
        }
        Choice {
            Kirigami.FormData.label: "A used-up model limit (Fable…) colours the icon at most:"
            model: [{text: "Amber", value: "amber"}, {text: "Red", value: "red"}]
            current: page.cfg_modelColour
            onPicked: v => page.cfg_modelColour = v
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: "Countdown"
        }
        Choice {
            Kirigami.FormData.label: "Show:"
            model: [{text: "Always", value: "always"}, {text: "Only when amber or red", value: "alert"}, {text: "Never", value: "never"}]
            current: page.cfg_countdownMode
            onPicked: v => page.cfg_countdownMode = v
        }
        Choice {
            Kirigami.FormData.label: "As:"
            model: [{text: "Time left (1h50m)", value: "remaining"}, {text: "Clock time (1:30 PM)", value: "clock"}]
            current: page.cfg_timeStyle
            onPicked: v => page.cfg_timeStyle = v
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
        }
        QQC2.SpinBox {
            id: refreshBox
            Kirigami.FormData.label: "Refresh every (minutes):"
            from: 1
            to: 60
        }
    }
}
