# Room building: tiles, pipes, dens, poles

## Tile model (what the reference game stores per tile)

Each tile has one **terrain** value and a set of **feature** flags. The reference uses five terrains: air, solid,
slope (a 45 degree corner), floor (a one-way platform) and shortcut entrance (a pipe mouth). Its features are
vertical pole, horizontal pole, pipe body, room exit, creature den, background wall, and a few hazard and decor
flags. Rooms are stored column by column from the top-left. This kit uses its own simpler format, below.

## This kit's room format (`room.js` output)

```
{ id, kind: "room" | "shelter" | "gate", w, h, screens: [nx, ny], water: rowIndex | -1, danger,
  exits:  [{ to, side, border: [x, y], mouth: [x, y], pipeLength }],
  dens:   [{ den, mouth, end, spawn }],
  shortcuts: [{ a: [x, y], b: [x, y], length }],
  doors (gate), sleepSpot (shelter), reachable, unreached,
  terrain:  base64 Uint8[w*h],    0 air, 1 solid, 2 slope, 3 platform, 4 pipe mouth
  features: base64 Uint16LE[w*h], bit 1 vertical pole, 2 horizontal pole, 4 pipe body, 8 room exit, 16 den end,
                                  32 background wall
  row-major, row 0 = bottom, x to the right }
```

## Measured composition (normal rooms)

- Solid share 35% to 65% by region (mean 55%). Air takes nearly all the rest.
- Slopes under 0.5% and platforms under 0.4% of tiles in every region. The reference world is blocky: slopes
  round off stair corners and platforms are rare ledges.
- Poles: 2.3 to 6.8 tiles of pole per 100 open tiles. Vertical runs are 1/5/15 tiles (p10/p50/p90, 5,173 runs).
  Horizontal runs are 1/3/10 (3,011 runs). Vertical poles are the climbing tool. Horizontal poles bridge gaps and
  give a perch.
- Background wall behind open space varies widely by region. It is visual only.
- Water: 0% to 87% of rooms have a water line, at a mean of 0.16 to 0.41 of the room height.

## Shapes

| measure | p10 / p50 / p90 |
|---|---|
| distance from an open tile to the nearest wall | 1 / 5 / 18 |
| distance from a solid tile to the nearest open tile | 1 / 5 / 17 |
| share of open space in the largest connected open area | 0.88 / 1 / 1 |
| open-area aspect (w/h) | 0.42 / 1.52 / 5.9 |
| headroom above a standable floor | 1 / 7 / 29 |
| walkable floor run | 2 / 2 / 8 to 10 |

So the open space is one connected cave per room (median), with thick walls, rooms wider than tall, and short
floor runs broken by steps. Plan for climbing rather than running.

## Pipes (shortcuts)

The reference counts 2,622 room-exit pipes, 897 den pipes and ~430 in-room shortcuts.

| pipe kind | length p10 / p50 / p90 (tiles) |
|---|---|
| to a room exit | 1 / 3 / 14 |
| to a den | 1 / 1 / 3 |
| in-room shortcut (mouth to mouth) | 9 / 21 / 37 |

- A room exit always goes through a pipe. The mouth is inside the room. The pipe runs through the wall to the
  border, often only 1 to 3 tiles. Some regions use long pipes (median 7 to 13) to thread exits through thick rock.
- In-room shortcuts let a small character skip a climb or cross the room inside the wall. They number 0.1 to 2.0
  per room by region.
- Dens are short dead-end pipes in walls and floors (median 1 tile).

## How `room.js` builds a room

1. **Exit pipes first.** For each exit, `room.js` picks a spot on its side (at least 7 tiles from the next exit)
   and samples a pipe length from the profile's p50 and p90. The pipe tiles are reserved so carving never cuts
   through them.
2. **Route.** One or two chamber anchors per screen, plus the exit mouths, are joined by a minimum spanning tree of
   winding tunnels (radius 1 to 2). Chambers are disks sized from the profile's open depth. The route is
   protected.
3. **Caverns.** fBm noise is thresholded, with the threshold found by bisection, so the solid share lands on the
   profile. Open pockets not connected to the route are filled back in, then two smoothing passes run.
4. **Slopes and platforms** are placed at the measured shares. Slopes go on stair corners. Platforms are 2 to 6
   tile ledges in tall open spans.
5. **Poles** are placed at the measured density and run lengths. Vertical poles stand on a floor. Horizontal poles
   are placed over gaps.
6. **Dens:** a mouth on a wall face next to open space, with a 1 to 3 tile pipe into the rock and the den at the
   end.
7. **In-room shortcuts:** a pipe through solid rock between two wall faces 9 to 37 tiles apart, at the profile's
   rate scaled by room size.
8. **Movement check and repair.** It runs a flood fill over a movement graph: walk on support, fall with one tile
   of drift, grab a pole from a jump, climb poles and 1-wide shafts, swim below the water line, float on the
   surface, and jump inside a `jumpUp x jumpAcross` box. Pipes join their two mouths. If an exit or den mouth is not
   reached, it finds a path through open space with few turns, puts vertical poles on its rises and horizontal
   poles over its gaps, and checks again. If no open path exists, it digs a 2-high tunnel.

Shelters are a small sealed chamber with one pipe. Gate rooms are a horizontal corridor with an exit at each end
and a door pair in the middle (`doors`).

## Movement assumptions

The reference game's movement was not decoded. The defaults are `--jumpUp 4 --jumpAcross 5` tiles, and the
character can crawl 1-tile tunnels and climb 1-wide shafts. Change these to your character's real reach. A higher
jump means fewer poles are needed. A character without shaft climbing needs `--jumpUp` equal to its jump, and the
repair step will add more poles.

## Dressing a generated room

The output is a gameplay blockout. Typical next steps, in your own art style:
- Replace solid tiles with your tileset (auto-tiling by neighbours) and add a background wall layer where the
  `background wall` bit is set.
- Give each pipe mouth a visible entrance frame and each den mouth a darker hole.
- Add hazards from the room's `danger` and `water` fields.
- Light each room by region palette. Shelters should read as safe at a glance.
