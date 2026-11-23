// One limit in the popup: name and %, subtitle, a bar in the limit's colour, then reset time and pace.
import QtQuick
import QtQuick.Layouts
import org.kde.plasma.components as PlasmaComponents
import org.kde.kirigami as Kirigami

ColumnLayout {
    required property var row
    spacing: 2
    Layout.fillWidth: true

    RowLayout {
        Layout.fillWidth: true
        PlasmaComponents.Label {
            text: row.name
            font.weight: Font.DemiBold
            Layout.fillWidth: true
        }
        PlasmaComponents.Label {
            text: row.pct
            font.weight: Font.DemiBold
            color: root.levelColour(row.level)
        }
    }
    PlasmaComponents.Label {
        text: row.subtitle
        opacity: 0.6
        font: Kirigami.Theme.smallFont
    }
    Rectangle {
        Layout.fillWidth: true
        Layout.topMargin: 3
        Layout.bottomMargin: 2
        height: 5
        radius: 2.5
        color: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g, Kirigami.Theme.textColor.b, 0.12)
        Rectangle {
            width: parent.width * row.fill
            height: parent.height
            radius: parent.radius
            color: row.level < 0 ? root.levelColour(-1) : (root.colourOn ? root.levelColour(row.level) : Kirigami.Theme.highlightColor)
        }
    }
    PlasmaComponents.Label {
        text: row.sub
        visible: text !== ""
        opacity: 0.75
        font: Kirigami.Theme.smallFont
        wrapMode: Text.WordWrap
        Layout.fillWidth: true
    }
}
