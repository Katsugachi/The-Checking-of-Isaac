-- Read-only telemetry for Binding of Isaac Repentance+ Lua 5.3.
-- It never draws from an item pool, opens a door, changes a save or invokes a debug command.
local mod = RegisterMod("The Checking of Isaac observer", 1)
local game = Game()
local marker = "ISAAC_CHECK_V1 "
local null = {}
local currentRun, currentFloor, seenRooms, previousInventory, floorOrdinal, pendingLevel
local previousCounts = {}
local pendingMother, dirtyRoom
local function jsonString(s)
  return '"' .. s:gsub('[%z\1-\31\\"]', function(c)
    if c == '"' then return '\\"' end
    if c == '\\' then return '\\\\' end
    return string.format("\\u%04x", c:byte())
  end) .. '"'
end
local function json(value)
  if value == null then return "null" end
  local t = type(value)
  if t == "string" then return jsonString(value) end
  if t == "number" or t == "boolean" then return tostring(value) end
  if t ~= "table" then error("Unsupported telemetry value: " .. t) end
  local parts = {}
  if value._array then
    for _, x in ipairs(value) do parts[#parts + 1] = json(x) end
    return "[" .. table.concat(parts, ",") .. "]"
  end
  for k, x in pairs(value) do parts[#parts + 1] = jsonString(k) .. ":" .. json(x) end
  table.sort(parts)
  return "{" .. table.concat(parts, ",") .. "}"
end
local function emit(event) Isaac.DebugString(marker .. json(event)) end
local function array() return { _array = true } end

-- RoomDescriptor has no vanilla Dimension method. Match the descriptor's list
-- identity against each candidate grid using the game API, not adjacency.
local function dimension(level, desc)
  if desc.GridIndex < 0 or desc.GridIndex > 168 then return null end
  for d = 0, 2 do
    local candidate = level:GetRoomByIdx(desc.SafeGridIndex, d)
    if candidate and candidate.Data and GetPtrHash(candidate) == GetPtrHash(desc) then return d end
  end
  return null
end
local function currentIdentity()
  local p = Isaac.GetPlayer(0)
  return {
    event = "run",
    seed = game:GetSeeds():GetStartSeedString(),
    playerType = p:GetPlayerType(),
    playerName = p:GetName(),
    players = game:GetNumPlayers(),
    difficulty = game.Difficulty,
    challenge = Isaac.GetChallenge(),
  }
end
local function reset(continued)
  currentRun, currentFloor, floorOrdinal, pendingLevel = nil, nil, 0, true
  seenRooms, previousInventory, previousCounts = {}, {}, {}
  pendingMother, dirtyRoom = nil, true
  if game:GetNumPlayers() > 0 then
    local event = currentIdentity()
    event.continued = continued
    currentRun = event
    emit(event)
  end
end
local function recordRoom(level, desc)
  if not desc or not desc.Data then return end
  local d = desc.Data
  local entry = {
    event = "room", floor = floorOrdinal, id = desc.ListIndex,
    index = desc.GridIndex, safeIndex = desc.SafeGridIndex, dimension = dimension(level, desc),
    roomType = d.Type, shape = d.Shape, variant = d.Variant, name = d.Name,
    spawnSeed = desc.SpawnSeed, awardSeed = desc.AwardSeed, decorationSeed = desc.DecorationSeed,
  }
  local fingerprint = json(entry)
  if seenRooms[entry.id] ~= fingerprint then
    seenRooms[entry.id] = fingerprint
    Isaac.DebugString(marker .. fingerprint)
  end
end
local function snapshot()
  if not currentRun then return end
  local level, room = game:GetLevel(), game:GetRoom()
  local stage, stageType = level:GetStage(), level:GetStageType()
  if stage < 1 then return end
  local start = level:GetStartingRoomIndex()
  local stageSeed = game:GetSeeds():GetStageSeed(stage)
  local ascent = level:IsAscent()
  local identity = table.concat({ stage, stageType, start, stageSeed, ascent and 1 or 0 }, ":")
  if pendingLevel or identity ~= currentFloor then
    pendingLevel, currentFloor, floorOrdinal = false, identity, floorOrdinal + 1
    seenRooms, previousInventory, previousCounts = {}, {}, {}
    emit({
      event = "floor", floor = floorOrdinal, stage = stage, stageType = stageType,
      start = start, stageSeed = stageSeed, ascent = ascent, curses = level:GetCurses(),
      name = level:GetName(),
    })
  end
  local rooms = level:GetRooms()
  if rooms.Size > 512 then error("Unexpected room count") end
  for i = 0, rooms.Size-1 do recordRoom(level, rooms:Get(i)) end

  local desc = level:GetCurrentRoomDesc()
  if not desc or not desc.Data then return end
  recordRoom(level, desc)
  if pendingMother and pendingMother.roomId == desc.ListIndex and pendingMother.floor == floorOrdinal and room:IsClear() then
    emit({
      event = "mother-defeated", floor = floorOrdinal, frame = game:GetFrameCount(),
      stage = stage, stageType = stageType, roomId = desc.ListIndex, roomType = desc.Data.Type,
      entityType = pendingMother.entityType, variant = pendingMother.variant, clear = true,
    })
    pendingMother = nil
  end
  local doors, pickups = array(), array()
  for slot = 0, 7 do
    local door = room:GetDoor(slot)
    if door then
      local roomDimension = dimension(level, desc)
      local target = roomDimension == null and level:GetRoomByIdx(door.TargetRoomIndex)
        or level:GetRoomByIdx(door.TargetRoomIndex, roomDimension)
      doors[#doors + 1] = {
        slot = slot, targetIndex = door.TargetRoomIndex,
        targetId = (target and target.Data and target.ListIndex) or null
      }
    end
  end
  for _, entity in ipairs(Isaac.FindByType(EntityType.ENTITY_PICKUP, PickupVariant.PICKUP_COLLECTIBLE, -1, false, false)) do
    local pickup = entity:ToPickup()
    if pickup and pickup.SubType > 0 then
      local cfg = Isaac.GetItemConfig():GetCollectible(pickup.SubType)
      pickups[#pickups + 1] = {
        id = pickup.SubType, name = cfg and cfg.Name or ("Collectible #" .. pickup.SubType),
        initSeed = pickup.InitSeed, price = pickup.Price, optionGroup = pickup.OptionsPickupIndex,
      }
    end
  end
  table.sort(pickups, function(a,b)
    if a.initSeed ~= b.initSeed then return a.initSeed < b.initSeed end
    return a.id < b.id
  end)
  local body = { event = "contents", floor = floorOrdinal, id = desc.ListIndex, doors = doors, pickups = pickups }
  local fingerprint = json(body)
  local visit = desc.VisitedCount
  if previousInventory[desc.ListIndex] ~= fingerprint or previousCounts[desc.ListIndex] ~= visit then
    previousInventory[desc.ListIndex], previousCounts[desc.ListIndex] = fingerprint, visit
    body.frame, body.visit = game:GetFrameCount(), visit
    emit(body)
  end
end
local failed = false
local function guarded(fn)
  if failed then return end
  local ok, err = pcall(fn)
  if not ok then
    failed = true
    emit({event = "error", message = tostring(err)})
  end
end
emit({event = "ready", exporter = "checking-of-isaac-observer/1"})
mod:AddCallback(ModCallbacks.MC_POST_GAME_STARTED, function(_, continued)
  failed = false
  guarded(function() reset(continued) end)
end)
mod:AddCallback(ModCallbacks.MC_POST_NEW_LEVEL, function() pendingLevel, dirtyRoom = true, true end)
mod:AddCallback(ModCallbacks.MC_POST_NEW_ROOM, function() dirtyRoom = true end)
mod:AddCallback(ModCallbacks.MC_POST_UPDATE, function()
  -- Recheck to capture boss pedestals, rerolls and deals created after room entry.
  if currentRun and (dirtyRoom or game:GetFrameCount() % 15 == 0) then
    dirtyRoom = false
    guarded(snapshot)
  end
end)
mod:AddCallback(ModCallbacks.MC_POST_NPC_DEATH, function(_, npc)
  if not currentRun or not EntityType.ENTITY_MOTHER or npc.Type ~= EntityType.ENTITY_MOTHER or npc.Variant ~= 10 then return end
  local level, room = game:GetLevel(), game:GetRoom()
  if level:GetStage() ~= LevelStage.STAGE4_2 or level:GetStageType() ~= StageType.STAGETYPE_REPENTANCE
    or room:GetType() ~= RoomType.ROOM_BOSS then return end
  pendingMother = {
    floor = floorOrdinal, roomId = level:GetCurrentRoomDesc().ListIndex, entityType = npc.Type, variant = npc.Variant,
  }
  dirtyRoom = true
end)
return mod
