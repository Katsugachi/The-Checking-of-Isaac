-- Optional pure Lua 5.3 regression: luac/Lua toolchains are not needed by the UI.
-- Run from repository root: lua5.3 tests/observer-callbacks.lua
local calls, records = {}, {}
ModCallbacks = {
  MC_POST_GAME_STARTED = 1, MC_POST_NEW_LEVEL = 2, MC_POST_NEW_ROOM = 3,
  MC_POST_UPDATE = 4, MC_POST_NPC_DEATH = 5,
}
EntityType, PickupVariant = { ENTITY_PICKUP = 5, ENTITY_MOTHER = 912 }, { PICKUP_COLLECTIBLE = 100 }
LevelStage, StageType, RoomType = { STAGE4_2 = 8 }, { STAGETYPE_REPENTANCE = 4 }, { ROOM_BOSS = 5 }
local mod = { AddCallback = function(_, event, handler) calls[event] = handler end }
function RegisterMod() return mod end
GetPtrHash = function(value) return value end
local stage, frame = 1, 1
local roomDesc = {
  Data = { Type = 1, Shape = 1, Variant = 2, Name = "testing" },
  GridIndex = 84, SafeGridIndex = 84, ListIndex = 0,
  SpawnSeed = 10, AwardSeed = 20, DecorationSeed = 30, VisitedCount = 1,
}
local level = {
  GetStage = function() return stage end, GetStageType = function() return 0 end,
  GetStartingRoomIndex = function() return 84 end, IsAscent = function() return false end,
  GetCurses = function() return 0 end, GetName = function() return "synthetic floor" end,
  GetRooms = function() return { Size = 1, Get = function() return roomDesc end } end,
  GetCurrentRoomDesc = function() return roomDesc end, GetRoomByIdx = function() return roomDesc end,
}
local room = { GetDoor = function() return nil end, IsClear = function() return true end }
local seeds = {
  GetStartSeedString = function() return "3JY1 6FLR" end, GetStageSeed = function() return stage * 10 end,
}
local player = { GetPlayerType = function() return 0 end, GetName = function() return "Isaac" end }
Isaac = {
  DebugString = function(line) records[#records + 1] = line end,
  GetPlayer = function() return player end, GetChallenge = function() return 0 end,
  FindByType = function() return {} end,
}
local game = {
  Difficulty = 0, GetLevel = function() return level end, GetRoom = function() return room end,
  GetSeeds = function() return seeds end, GetNumPlayers = function() return 1 end,
  GetFrameCount = function() return frame end,
}
function Game() return game end

dofile("port-mod/main.lua")
local function fire(event, ...) calls[ModCallbacks[event]](mod, ...) end
local function count(event)
  local n = 0
  for _, line in ipairs(records) do if line:find('"event":"' .. event .. '"', 1, true) then n = n + 1 end end
  return n
end
local function enterFloor()
  -- The real game dispatches new room before new level.
  fire("MC_POST_NEW_ROOM")
  fire("MC_POST_NEW_LEVEL")
  fire("MC_POST_UPDATE")
  frame = frame + 15 - (frame % 15)
  fire("MC_POST_UPDATE")
end
fire("MC_POST_GAME_STARTED", false)
enterFloor()
assert(count("floor") == 1, "initial floor emitted exactly once")
stage, frame = 2, frame + 1
enterFloor()
assert(count("floor") == 2, "transition emitted exactly once despite callback order")
frame = frame + 1
enterFloor()
assert(count("floor") == 3, "genuine same-stage regeneration remains a distinct floor occurrence")
fire("MC_POST_GAME_STARTED", false)
frame = 1
enterFloor()
assert(count("run") == 2 and count("floor") == 4, "native restart resets run and floor tracking")
assert(count("error") == 0, table.concat(records, "\n"))
print("observer callback ordering and restart lifecycle passed")
