# Cycle, karma, spawns

## The cycle timer (decoded from the reference game's code)

- The simulation runs at **40 ticks per second**.
- Each cycle rolls its length: `seconds = lerp(min, max, u)`, with default min/max of **400 / 800 s** (both can
  be configured). `u` is uniform. One mode skews it toward long cycles: `u = 0.35 + 0.65 * r^1.2`. Another mode
  always uses the max. Ticks = seconds * 40, so 16,000 to 32,000.
- Multipliers: a harder character gets 0.33 to 0.5 of the length (region dependent), a cold-world mode x0.7, and
  there is a global user setting.
- **Start-up:** 60 s at the start of a cycle (15 s in some modes) while the light settles.
- **Precycle:** each region has a chance (0 to 100%) that a cycle opens with a survivable rain phase lasting
  4,800 to 12,000 ticks (2 to 5 min), before the dry window.
- **Warning:** the "rain approaching" meter runs over the last **2,400 ticks (60 s)**:
  `approach = inverseLerp(0, 2400, ticksLeft)`.
- **Screen shake:** in the last 20% of the warning (12 s), rising as `(1 - inverseLerp(0, 0.2, approach))^2`.
- **Rain hit:** at `timer >= cycleLength` the deadly rain starts. How it kills depends on each room's danger type:
  - Rain (the default): sweeps and crushes.
  - Flood: the water rises.
  - FloodAndRain: both.
  - None: sheltered interiors.
  - Storm variants exist in some regions.
- Sunset starts 2% to 4.5% of the way into the cycle, and the palette fades to dusk and then night as the rain
  nears.

Measured danger-type shares per region are in `profiles.<role>.dangerShare`. Most rooms use the default rain.
Water regions lean on Flood. The sanctum region is almost entirely None.

`node scripts/cycle.js timeline --cycles 8 --precycle 20 --skew` prints a schedule.

## Karma and gates (decoded)

- Karma levels 1 to 5 (up to 10 after a late upgrade).
- Surviving a cycle in a shelter with enough food raises karma by 1. Dying lowers it by 1, unless a protector
  (a rare item eaten that cycle) keeps it.
- A gate opens when `karma >= requirement` for the side you approach from. In code that is
  `(requirement - 1) <= karmaIndex`. A carried allied creature can add its own karma bonus.
- So a requirement-5 gate means "survive four cycles in a row" from the lowest karma.
  `node scripts/cycle.js karma --success 0.7 --protect 0.2` gives the expected number of cycles. At a 70%
  success rate, requirement 3 takes a median of 3 cycles and requirement 5 takes 6 (p90 13).

Design use: requirements are a soft timer on exploration. Place the high ones where you want the player to have
mastered the cycle first. Use asymmetric gates for one-way-feeling routes. Keep one easy way out of the start.

## Dens and spawns

- A **spawn line** binds a creature type, an optional group size, and optional difficulty tags to a room and den
  index. There are 873 lines across 12 regions.
- **Group sizes:** median 1, p90 7, max 30. Swarm swimmers and swarm crawlers come in groups.
- **No spawns in shelters or gate rooms.**
- **Off-map dens** hold large flyers and roaming hunters that enter the region through exits.
- **Room attraction:** per region, each creature type may like, avoid, or be forbidden from given rooms. Use this
  to keep a big hunter out of a starter loop or draw it to an arena.

### Density by distance from the nearest shelter

| hops from shelter | spawns per room | predator share |
|---|---|---|
| 1 | 2.03 | 0.49 |
| 2 | 2.40 | 0.49 |
| 3 | 1.77 | 0.42 |
| 4 | 1.44 | 0.58 |
| 5 | 1.39 | 0.67 |
| 6+ | 0.56 | 0.53 |

The rooms next to shelters are busy (food and threats close to safety). Far rooms are emptier but meaner.
`region.js` applies this table.

### Lineage dens (escalation)

A lineage den holds a chain such as `none(0.3) -> stalker(0.4) -> eliteStalker(0.2) -> apexStalker(0)`. When
the den's creature dies, the den moves to the next step with the listed chance, and a `none` step can advance on
its own. Measured: 170 lineage dens; chain length 2/3/4 (p10/p50/p90); 19% start empty; advance chance
0.1/0.4/0.5; the last step is always terminal (0). Rooms where the player keeps killing things get nastier over
time. `node scripts/cycle.js lineage --region R.json --kill 0.3 --cycles 20` shows the spread.

### Difficulty variants

Spawn lines can be tagged per difficulty or character. Measured line counts:

| tag | lines |
|---|---|
| all | 267 |
| hard only | 283 |
| easy only | 114 |
| normal only | 98 |
| normal + easy | 80 |
| normal + hard | 31 |

So the hard variant is mostly its own spawn list, not the normal list plus extras. Write a separate list for each
difficulty you ship.

### Generic creature roles used in the profiles

`stalker`, `eliteStalker`, `apexStalker` (ground hunters by tier); `aerialHunter`; `ambushHunter`;
`armoredCrawler`; `ambushTrap` (things that wait in place); `swarmSwimmer`, `swarmCrawler`; `apexSwimmer`;
`territorialFlyer`; `neutralFaction` (a tribe that trades or fights); `passiveFauna` (food and ambience).
`profiles.<role>.spawnRoleShare` gives each region's mix. Water regions are 57% to 71% `swarmSwimmer`. The dark
region is 79% `swarmCrawler`. The starter mix is broad and fairly even.
