# World structure: regions, rooms, shelters, gates

All numbers were measured from the 12 base regions of one shipped survival platformer (632 rooms, 74 shelters,
36 gate rooms, 18 gates). Use them as targets, not as a map to copy.

## World level

- The world is a set of **regions**, each its own room graph. Regions are joined only through **gate rooms**: a
  gate room on each side, and passing the gate swaps to the other region.
- 12 regions and 18 gates. Gates per region: 2 (2 regions), 3 (8), 4 (2). The region graph is a sparse web, not a
  hub.
- Each gate has a karma requirement **per side**. Requirements 1/2/3/4/5 occur 9/9/9/4/5 times over the 36 sides.
  28% of gates have the same requirement both ways. Asymmetric gates make a direction easy one way and hard the
  other, which steers first-time routes without walls.
- Requirements do not climb steadily with distance from the start: the mean requirement to enter a region 1, 2, 3
  or 4 regions from the start is 3.2, 2.6, 2.1 and 3.0. A hard gate next to the start, with an easy way around, is a
  normal pattern. `world.js` keeps at least one exit from the start region at requirement 1 or 2.

## Region level (room graph)

| measure | range over the 12 regions |
|---|---|
| rooms | 37 to 71 |
| independent loops (E - V + 1) | 3 to 14 |
| diameter (rooms) | 14 to 31 |
| mean degree | 2.1 to 2.4 |
| shelters | 3 to 10 (one per 5 to 18 rooms) |
| gate rooms | 2 to 4 |
| hops to the nearest shelter (mean) | 2.2 to 4.7 (p90 3 to 11, max 4 to 16) |

Exits per normal room: 1: 4%, 2: 50%, 3: 33%, 4: 10%, 5 or more: 2%.

Rules that hold in every region:
- **Shelters are leaves.** A shelter has exactly one connection, and it hangs off a corridor room. Nearly every
  "dead end" in the graph is a shelter.
- **Gate rooms sit at the periphery**, far from the region's centre and from each other.
- **Shelters and gate rooms never hold creature spawns.**
- Loops connect rooms 3 to 9 hops apart. They give the player a second way home when a predator blocks the first.

How `region.js` builds it: a backbone path plus short side branches (1 to 4 rooms), then loops between dead ends,
then gate rooms on far dead ends, then shelters placed by a greedy cover with controlled randomness. It builds the
graph about 90 times, varying the backbone length and how evenly shelters spread, and keeps the build closest to
the profile's diameter and mean hops-to-shelter.

## Room sizes (screens)

One screen is 1024x768 px. With 20 px tiles that is 51.2 x 38.4 tiles; camera positions step by ~1021 x 761 px.

| screen grid | rooms | median tiles |
|---|---|---|
| 1x1 | 324 | 48 x 35 |
| 1x2 | 55 | 48 x 78 |
| 3x1 | 50 | 155 x 35 |
| 1x3 | 42 | 54 x 121 |
| 2x1 | 41 | 104 x 35 |
| 5x1 | 25 | 255 x 35 |
| 2x2 | 20 | 104 x 78 |
| 4x1 | 19 | 204 x 35 |

Rule: width ~ 51*nx + 2 and height ~ 39*ny - 3 tiles, except one-screen rooms (48 x 35). Screens per normal room:
1: 215, 2: 94, 3: 93, 4: 49, 5: 34, 6 to 12: 37. Shelters and gate rooms are one screen. Most rooms are a single
row or column of screens; full 2D grids (2x2, 3x3) are rare.

## Map layout

Exit sides over all pipe exits: left 817, right 786, bottom 534, top 374, interior 111. Horizontal travel
dominates and up-exits are the rarest. `region.js` places rooms by BFS from the centre, picking the side for each
neighbour with these weights and pushing it outward until it fits. It then derives each exit's side from where the
neighbour actually landed, so room sides and the map agree.

## Profiles

`data/measured.json` holds one profile per measured region, under a generic role name:

| profile | rooms | loops | shelters | gates | hops to shelter mean/p90/max | diameter | screens p50/p90 | vert/horiz rooms | solid % | water rooms % | poles /100 open | pipe to exit p50/p90 | in-room shortcuts/room | dens/room |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| skyChimneys | 37 | 3 | 4 | 3 | 3.15/5/6 | 14 | 2/4 | 17/15 | 42.48 | 0 | 6.79 | 8/23 | 2.04 | 1.2 |
| floodedDrains | 45 | 4 | 4 | 3 | 3.32/5/7 | 14 | 1/3 | 7/16 | 65.49 | 68.42 | 4.45 | 3/13 | 0.6 | 1.13 |
| industrialHeights | 50 | 7 | 6 | 4 | 3.11/5/6 | 16 | 2/3 | 16/18 | 61.82 | 5 | 4.36 | 3/12 | 1.02 | 0.98 |
| marshWorks | 52 | 6 | 8 | 3 | 2.64/4/5 | 17 | 2/3 | 13/31 | 62.55 | 51.22 | 3.18 | 4/11 | 0.46 | 2.24 |
| windSpires | 38 | 6 | 3 | 2 | 3.63/6/6 | 16 | 2/4 | 11/17 | 34.68 | 0 | 4.81 | 7/25 | 0.84 | 1.73 |
| startOutskirts | 54 | 11 | 3 | 3 | 4.31/8/11 | 17 | 1/2 | 8/25 | 61.75 | 4.17 | 5.97 | 3/10 | 0.8 | 1.29 |
| darkWarrens | 71 | 9 | 10 | 3 | 2.72/4/7 | 23 | 2/5 | 15/38 | 55.49 | 6.9 | 5.4 | 3/14 | 0.51 | 2.29 |
| drownedShore | 58 | 9 | 10 | 3 | 2.23/3/4 | 15 | 3/6 | 17/25 | 57.47 | 86.67 | 4.09 | 3/17 | 0.32 | 2.78 |
| openFields | 49 | 4 | 7 | 3 | 2.69/4/6 | 18 | 3/6 | 5/28 | 55.55 | 12.82 | 4.1 | 4/16 | 0.28 | 2.13 |
| linearRidge | 50 | 3 | 7 | 4 | 2.7/4/6 | 31 | 3/8 | 13/20 | 48.16 | 0 | 5.04 | 4/18 | 1.21 | 2.46 |
| deepCaves | 59 | 11 | 7 | 3 | 4.71/11/16 | 22 | 4/9 | 11/36 | 58.32 | 8.16 | 2.25 | 4/14 | 0.84 | 2.2 |
| machineCore | 69 | 14 | 5 | 2 | 4.03/7/9 | 20 | 2/6 | 17/14 | 50.22 | 0 | 6.69 | 3/7 | 0.13 | 0.37 |

Reading the table as design patterns:
- **Starter region**: few shelters but many loops (`startOutskirts`: 3 shelters, 11 loops, mean 4.3 hops). The
  player learns to plan a route home.
- **Water regions**: many shelters, very short hops (`drownedShore`: 10 shelters, 2.2 hops), because swimming is
  slow and water hides threats.
- **Hard late region**: long hops with a long tail (`deepCaves`: p90 11, max 16) and many loops.
- **Vertical regions**: low solid share and long pipes (`skyChimneys`, `windSpires`: 35 to 42% solid, exit pipes
  of 7 to 8 tiles median), and many in-room shortcuts (`skyChimneys` 2.0 per room).
- **Linear region**: diameter 31 from 50 rooms with only 3 loops: a long ridge you travel along.
- **Sanctum region**: almost no spawns (0.37 dens per room), no rain danger in most rooms, and many loops.

## Region parameters beyond the graph

Measured per region in the source data, and worth giving your own regions:
- Precycle chance: the chance a cycle opens with a survivable rain phase.
- Food swarm rooms: 0 to 8 rooms with roaming food swarms that deplete and come back after 2 to 7 cycles.
- Overseer-style guide spawn chance (e.g. 0.8, 0 to 4 guides).
- Per room, each creature type can like, avoid or be forbidden from that room (a room attraction table).
- Subregions: named sub-areas inside a region, for the map and music.
