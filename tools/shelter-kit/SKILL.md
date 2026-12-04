---
name: shelter-cycle-world-kit
description: Design and generate survival-platformer worlds built from screen-sized rooms joined by pipe exits, where a deadly cycle timer forces the player to reach a shelter before the rain. Builds the region graph (corridor rooms, loops, shelter leaves at a measured hop spacing, gate rooms at the edge), a map layout with exit sides, rooms sized in whole screens, and each room's tile grid (rock frame, carved route, caverns tuned to a solid share, pipes, in-room shortcuts, creature dens, poles, platforms, slopes, water) with a movement check that repairs unreachable exits. Joins regions with karma gates (per-side requirements), places den spawns and escalating lineage dens by distance from shelters, and simulates the cycle timer, karma progression and lineages. Ships Node scripts and numbers measured from Rain World's 12 base regions (632 rooms). Use to lay out a cycle-survival or ecosystem platformer world, size rooms and shelters, tune gates, spawns and cycle length, or port the pipeline to Godot, Unity or web.
---

# Shelter-cycle world kit

A world generator and design reference for 2D survival platformers where the world is a web of screen-sized
rooms joined by pipes, creatures live in dens inside the walls, and every cycle ends in a deadly rain that only a
shelter survives. Everything runs with plain Node (no packages).

**Original content only.** The numbers were measured from one shipped game. The rooms, maps, region names,
creatures and art you make with this kit must be your own. Region profiles in `data/measured.json` are generic
roles (`startOutskirts`, `drownedShore`, `darkWarrens` ...) and creature types are generic roles (`stalker`,
`aerialHunter`, `swarmSwimmer` ...). The sample uses invented names. Do not recreate the reference game's maps,
rooms, creatures or look.

## Pipeline

```
node scripts/world.js  --config sample/world-config.json --dir world/ --rooms 1 [--png 1]   # regions + gates + every room
node scripts/region.js --profile darkWarrens --rooms 45 --prefix KH --seed 3 --out KH.json --png KH_map.png
node scripts/room.js   --region KH.json --room KH_07 --out KH_07.json --png KH_07.png       # one room
node scripts/room.js   --region KH.json --all --dir KH_rooms/ [--png 1]                     # all rooms + summary vs profile
node scripts/room.js   --profile windSpires --screens 1x3 --exits bottom,top,left --png t.png   # quick test room
node scripts/cycle.js  timeline --cycles 8 --precycle 20          # cycle lengths, warning and shake times
node scripts/cycle.js  karma --success 0.7 --protect 0.2          # cycles needed to open a gate of each requirement
node scripts/cycle.js  lineage --region KH.json --kill 0.3        # how far lineage dens escalate
```

Every script prints **got vs want** against the measured profile, so you can see when a change drifts away from
the reference numbers.

## How the reference world is built (the short version)

- **Rooms are whole screens.** One screen is 1024x768 px = 51.2 x 38.4 tiles of 20 px. A one-screen room is
  48x35 tiles. Larger rooms are grids of screens: width ~ 51*nx + 2, height ~ 39*ny - 3. 41% of normal rooms are one
  screen, and long strips (3x1, 5x1, 1x3) are common.
- **Every connection is a pipe.** A room exit is a pipe that starts at the room border and ends in a mouth inside
  the room (median 3 tiles long, p90 14). Rooms have 2 (50%) or 3 (33%) exits. Only ~4% of normal rooms are dead
  ends.
- **Shelters are leaves.** Each shelter is a one-screen room with exactly one exit, hung off a corridor room.
  The mean distance to the nearest shelter is 2.2 to 4.7 rooms depending on the region. This number is the main
  difficulty knob for a cycle.
- **Regions are long, loopy graphs.** 37 to 71 rooms, 3 to 14 independent loops, diameter 14 to 31 rooms, mean
  degree 2.1 to 2.4.
- **Gates join regions.** Each region has 2 to 4 gate rooms at its periphery. A gate has a karma requirement
  (1 to 5) per side, and 28% of gates are symmetric. The player gains karma by surviving a cycle and loses it by
  dying, so a requirement means "survive N cycles in a row first".
- **Creatures live in dens.** A den is a pipe end in a wall. Shelters and gate rooms never hold spawns. Spawn
  density peaks 1 to 2 rooms from a shelter (2.0 to 2.4 per room) and thins out far away (0.6). The predator share
  rises with distance. 170 lineage dens escalate from weak to strong when their creature dies (chains of 2 to 4,
  advance chance 0.1 to 0.5).
- **The cycle.** Default length is 400 to 800 s (16,000 to 32,000 ticks at 40 ticks/s), rolled each cycle.
  A warning starts 60 s before the rain and the screen shakes in the last 12 s. Some regions can open a cycle with
  a 2 to 5 minute survivable precycle rain. Each room's danger type (Rain, Flood, FloodAndRain, None) says how the
  rain kills there.

## Reference docs

- `reference/world-structure.md`: the region graph, shelters, gates, loops, map layout, room sizes and the
  profile table.
- `reference/room-building.md`: the tile format, pipes, carving, caverns, poles, dens, shortcuts, water, and the
  movement check with its assumptions.
- `reference/cycle-karma-spawns.md`: the cycle timer, karma and gates, dens, lineages, spawn roles, difficulty
  variants and danger types.
- `reference/porting.md`: loading the JSON in Godot, Unity or a web engine; collision, pipes, cameras and the timer.
- `data/measured.json`: all measured numbers. Profiles are under `profiles.<role>`.

## Working with a user's game

1. Pick a profile per region, or copy one and edit it. The numbers that matter most are `hopsToShelter`
   (pressure), `loops` (route choice), `tilesPct.solid` (how cramped rooms feel), `waterRoomsPct`,
   `densPerRoom` and `spawnRoleShare`.
2. Movement in the room check is an assumption, not a measurement: `--jumpUp 4 --jumpAcross 5` tiles, with
   climbing on poles and in 1-wide shafts. Set it to your character's real jump before trusting "reachable".
3. Map the generic creature roles to the user's own creatures. Map danger types to their hazard.
4. Generated rooms are a blockout. Hand-dress them with the user's own tileset, props and lighting.
