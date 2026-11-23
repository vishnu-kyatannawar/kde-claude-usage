// The panel: icon (or the problem's icon), the session % and any amber/red limits, then the countdown.
import QtQuick
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents
import org.kde.kirigami as Kirigami

MouseArea {
    id: compact

    readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical

    Layout.minimumWidth: vertical ? -1 : row.implicitWidth + Kirigami.Units.smallSpacing * 2
    Layout.preferredWidth: Layout.minimumWidth
    hoverEnabled: true
    onClicked: root.expanded = !root.expanded

    RowLayout {
        id: row
        anchors.centerIn: parent
        spacing: Kirigami.Units.smallSpacing

        Kirigami.Icon {
            Layout.preferredWidth: Kirigami.Units.iconSizes.smallMedium
            Layout.preferredHeight: Kirigami.Units.iconSizes.smallMedium
            source: root.shownProblem ? root.verdictIcon : Qt.resolvedUrl("../images/claude-usage.svg")
            isMask: !root.shownProblem
            color: root.levelColour(root.panelLevel)
        }

        PlasmaComponents.Label {
            textFormat: Text.StyledText
            text: root.panelText
            color: root.panelLevel < 0 ? root.levelColour(-1) : Kirigami.Theme.textColor
            visible: text !== ""
        }

        PlasmaComponents.Label {
            visible: !compact.vertical && root.cdText !== ""
            text: (root.cdKind === "out" ? "⌛" : "⏰") + root.cdText
            color: root.levelColour(root.cdLevel)
        }
    }
}
