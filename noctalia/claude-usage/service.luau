--!nonstrict
-- Runs view.mjs (fetch, schedule and rules) every 30 s and publishes its view as state "view" for the bar widget
-- and the popup. One run at a time: a request that arrives during a run waits for it. The widget and popup ask for
-- runs through state "request" ({ reason = "open" | "refresh", at = ms }).

local HELPER = noctalia.pluginDir() .. "/view.mjs"
local STATE_FILE = noctalia.pluginDataDir() .. "/state.json"
local SETTINGS = {
  "number_mode", "color_enabled", "show_limits", "pace_hours", "work_days", "work_start", "work_end",
  "amber_at", "model_colour", "countdown_mode", "time_style", "refresh_minutes",
}
local GREY = "#9a9996"

local busy = false
local queued = nil

local function settingsJson()
  local values = {}
  for _, key in ipairs(SETTINGS) do
    values[key] = noctalia.getConfig(key)
  end
  return noctalia.json.encode(values)
end

-- Shown when view.mjs itself can't run (no node on PATH, or it crashed)
local function helperFailed(detail)
  return {
    bar = { glyph = "alert-triangle", glyphColour = GREY, textColour = GREY, parts = { { text = "--", colour = GREY } } },
    tooltip = "Claude usage\nThe usage helper failed: " .. detail,
    verdict = { title = "Usage helper failed", text = detail, glyph = "alert-triangle" },
    rows = {},
    status = "No data yet",
    problem = true,
    signIn = false,
  }
end

local function run(reason)
  if busy then
    if reason ~= "tick" or queued == nil then
      queued = reason
    end
    return
  end
  busy = true
  noctalia.state.set("busy", true)
  -- view.mjs waits up to 40 s for fetch.py, whose request times out after 20 s
  local started = noctalia.runAsync({ "node", HELPER, STATE_FILE, reason, settingsJson() }, function(result)
    local view = nil
    if result.exitCode == 0 and not result.timedOut then
      view = noctalia.json.decode(result.stdout)
    end
    if view == nil then
      noctalia.log("view.mjs failed (exit " .. tostring(result.exitCode) .. "): " .. (result.stderr or ""))
      view = helperFailed(result.timedOut and "it took longer than 45 seconds." or "is node installed?")
    end
    noctalia.state.set("view", view)
    busy = false
    noctalia.state.set("busy", false)
    if queued ~= nil then
      local next = queued
      queued = nil
      run(next)
    end
  end, 45000)
  if not started then
    busy = false
    noctalia.state.set("busy", false)
    noctalia.state.set("view", helperFailed("node could not be started."))
  end
end

noctalia.state.watch("request", function(request)
  if request and request.reason then
    run(request.reason)
  end
end)

-- `noctalia msg plugin vishnu-kyatannawar/claude-usage:poll all refresh`
function onIpc(event)
  if event == "refresh" then
    run("refresh")
  end
end

-- Countdowns move and "soon" draws closer even when the numbers don't; view.mjs fetches only when the poll is due
noctalia.setUpdateInterval(30000)
function update()
  run("tick")
end

function onConfigChanged()
  run("tick")
end

run("tick")
