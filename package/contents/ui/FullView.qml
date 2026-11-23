// The popup: verdict (or the problem), one row per limit, then when it was updated, Sign in… and Refresh.
import QtQuick
import QtQuick.Layouts
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.extras as PlasmaExtras
import org.kde.kirigami as Kirigami

PlasmaExtras.Representation {
    Layout.minimumWidth: Kirigami.Units.gridUnit * 20
    Layout.preferredWidth: Kirigami.Units.gridUnit * 22
    Layout.minimumHeight: content.implicitHeight + Kirigami.Units.largeSpacing * 2
    collapseMarginsHint: true

    ColumnLayout {
        id: content
        anchors.fill: parent
        anchors.margins: Kirigami.Units.largeSpacing
        spacing: Kirigami.Units.largeSpacing

        ColumnLayout {
            visible: root.verdictTitle !== ""
            spacing: 2
            Layout.fillWidth: true
            RowLayout {
                spacing: Kirigami.Units.smallSpacing
                Kirigami.Icon {
                    visible: root.verdictIcon !== ""
                    source: root.verdictIcon
                    Layout.preferredWidth: Kirigami.Units.iconSizes.small
                    Layout.preferredHeight: Kirigami.Units.iconSizes.small
                }
                PlasmaComponents.Label {
                    text: root.verdictTitle
                    font.weight: Font.Bold
                    color: root.verdictLevel < 0 ? Kirigami.Theme.textColor : root.levelColour(root.verdictLevel)
                }
            }
            PlasmaComponents.Label {
                text: root.verdictText
                wrapMode: Text.WordWrap
                opacity: 0.85
                Layout.fillWidth: true
            }
        }

        Kirigami.Separator {
            visible: root.rows.length > 0
            Layout.fillWidth: true
        }

        Repeater {
            model: root.rows
            delegate: LimitRow {
                required property var modelData
                row: modelData
                opacity: root.shownProblem ? 0.5 : 1
            }
        }

        PlasmaComponents.Label {
            visible: root.rows.length === 0 && root.verdictTitle === ""
            text: "Waiting for the first reading…"
            opacity: 0.7
        }

        Kirigami.Separator {
            Layout.fillWidth: true
        }

        RowLayout {
            Layout.fillWidth: true
            PlasmaComponents.Label {
                text: root.statusText
                opacity: 0.7
                font: Kirigami.Theme.smallFont
                Layout.fillWidth: true
                elide: Text.ElideRight
            }
            PlasmaComponents.Button {
                visible: root.showSignIn
                text: "Sign in…"
                icon.name: "dialog-password"
                onClicked: root.signIn()
            }
            PlasmaComponents.Button {
                text: "Refresh"
                icon.name: "view-refresh"
                enabled: !root.busy
                onClicked: root.refresh()
            }
        }
    }
}
