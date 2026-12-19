--!nonstrict
-- The bar item: gauge (or the problem's glyph), the session % and any amber/red limits each in its own colour,
-- then the countdown. Click opens the popup. Draws the view the poll service publishes; decides nothing itself.

local POPUP = "vishnu-kyatannawar/claude-usage:popup"

local function render(view)
  local vertical = barWidget.isVertical()
  local container = vertical and ui.column or ui.row
  if view == nil then
    barWidget.render(container({ gap = 4, align = "center" }, {
      ui.glyph({ name = "gauge", size = 15, color = "#9a9996" }),
      ui.label({ text = "…", color = "#9a9996" }),
    }))
    barWidget.setTooltip("Claude usage\nNo data yet")
    return
  end
  local bar = view.bar
  local children = { ui.glyph({ name = bar.glyph, size = 15, color = bar.glyphColour }) }
  for i, part in ipairs(bar.parts) do
    -- A side bar is too narrow for more than the session number
    if vertical and i > 1 then
      break
    end
    if i > 1 then
      table.insert(children, ui.label({ text = "·", color = bar.textColour }))
    end
    table.insert(children, ui.label({ text = part.text, color = part.colour, fontWeight = "semibold" }))
  end
  if bar.countdown and not vertical then
    table.insert(children, ui.glyph({ name = bar.countdown.glyph, size = 13, color = bar.countdown.colour }))
    table.insert(children, ui.label({ text = bar.countdown.text, color = bar.countdown.colour }))
  end
  barWidget.render(container({ gap = 4, align = "center" }, children))
  barWidget.setTooltip(view.tooltip)
end

noctalia.state.watch("view", render)
render(noctalia.state.get("view"))

function onClick()
  noctalia.togglePanel(POPUP)
end
