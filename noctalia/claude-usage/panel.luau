--!nonstrict
-- The popup: verdict (or the problem), one row per limit with a bar, when it was updated, Sign in… and Refresh.
-- Opening it asks the poll service for fresh numbers if the last try is over a minute old.

local MUTED = "on_surface_variant"
local TEXT_WIDTH = 340

local view = noctalia.state.get("view")
local busy = noctalia.state.get("busy") == true
local isOpen = false

local function request(reason)
  noctalia.state.set("request", { reason = reason, at = noctalia.nowMs() })
end

local function limitRow(row)
  local children = {
    ui.row({ align = "center", gap = 8 }, {
      ui.label({ text = row.name, fontWeight = "semibold", flexGrow = 1 }),
      ui.label({ text = row.pct, fontWeight = "semibold", color = row.colour }),
    }),
    ui.label({ text = row.subtitle, fontSize = 11, color = MUTED }),
    ui.progress({ progress = row.fill, fill = row.colour or "primary", track = "on_surface/0.12", height = 5, radius = 2.5 }),
  }
  if row.sub ~= "" then
    table.insert(children, ui.label({ text = row.sub, fontSize = 11, color = MUTED, maxWidth = TEXT_WIDTH, maxLines = 2 }))
  end
  return ui.column({ key = row.key, gap = 3, opacity = view.problem and 0.5 or 1 }, children)
end

local function render()
  if not isOpen then
    return
  end
  local children = {}
  local verdict = view and view.verdict
  if verdict then
    local title = {}
    if verdict.glyph then
      table.insert(title, ui.glyph({ name = verdict.glyph, size = 16 }))
    end
    table.insert(title, ui.label({ text = verdict.title, fontSize = 15, fontWeight = "bold", color = verdict.colour }))
    table.insert(children, ui.column({ gap = 4 }, {
      ui.row({ gap = 6, align = "center" }, title),
      ui.label({ text = verdict.text, maxWidth = TEXT_WIDTH, maxLines = 4 }),
    }))
  end
  if view and #view.rows > 0 then
    table.insert(children, ui.separator({}))
    for _, row in ipairs(view.rows) do
      table.insert(children, limitRow(row))
    end
  elseif not verdict then
    table.insert(children, ui.label({ text = "Waiting for the first reading…", color = MUTED }))
  end
  table.insert(children, ui.separator({}))
  local footer = {
    ui.label({ text = view and view.status or "No data yet", fontSize = 11, color = MUTED, flexGrow = 1, maxLines = 1 }),
  }
  if view and view.signIn then
    table.insert(footer, ui.button({
      key = "sign-in", text = "Sign in…", glyph = "login", controlSize = "sm", enabled = true, onClick = "onSignIn",
    }))
  end
  -- Keys keep each button's own control: a retained control keeps its last `enabled` when a render leaves it out
  table.insert(footer, ui.button({
    key = "refresh", text = "Refresh", glyph = "refresh", controlSize = "sm", enabled = not busy, onClick = "onRefresh",
  }))
  table.insert(children, ui.row({ gap = 8, align = "center" }, footer))
  panel.render(ui.column({ gap = 12 }, children))
end

noctalia.state.watch("view", function(value)
  view = value
  render()
end)
noctalia.state.watch("busy", function(value)
  busy = value == true
  render()
end)

function onOpen()
  isOpen = true
  render()
  request("open")
end

function onClose()
  isOpen = false
end

function onRefresh()
  request("refresh")
end

-- The same sign-in as the Plasma widget's: Claude Code's own browser login, in a terminal
function onSignIn()
  noctalia.runInTerminal("claude auth login --claudeai")
  panel.close()
end
