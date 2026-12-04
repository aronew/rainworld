# Porting to an engine

## Loading a room

```js
// web / Node
const r = JSON.parse(text);
const T = Uint8Array.from(atob(r.terrain), c => c.charCodeAt(0));           // w*h, row 0 = bottom
const Fb = Uint8Array.from(atob(r.features), c => c.charCodeAt(0));
const F = new Uint16Array(Fb.buffer);                                         // little-endian Uint16
const at = (x, y) => y * r.w + x;
```

- **Godot 4:** `Marshalls.base64_to_raw(r.terrain)` gives a `PackedByteArray`. For features, read pairs as
  `bytes[2k] | bytes[2k+1] << 8`. Fill a `TileMapLayer` with `set_cell(Vector2i(x, h - 1 - y), ...)`, since Godot's
  y axis points down.
- **Unity:** `Convert.FromBase64String`, then `BitConverter.ToUInt16(bytes, 2*k)`. Use a `Tilemap` with
  `SetTile(new Vector3Int(x, y, 0), ...)`; row 0 = bottom matches Unity's up axis.

## Collision

- Terrain 1 (solid) is a full block. Terrain 2 (slope) is a 45 degree triangle: pick the orientation from which
  neighbour is open. Terrain 3 (platform) is one-way, solid from above only. Terrain 4 (pipe mouth) is not solid;
  it is a trigger.
- Poles (feature bits 1 and 2) are climbable or grabbable trigger strips, not colliders.
- Water: everything below row `water` is liquid.

## Pipes

- Pipe travel is instant or animated movement along the pipe tiles: walk the `PIPE` bit from one mouth to the
  other end. Room exits end at the border tile flagged `EXIT`. Load the neighbour room named in `exits[i].to` and
  come out of the neighbour's mouth for the exit that points back.
- Creatures use the same pipes. A den's `end` tile is where its creature waits between outings.
- Keep a small delay (a fraction of a second per tile) so pipes feel like tunnels and predators can follow you
  through them.

## Cameras

- One camera position per screen of the room, in a grid of `screens[0] x screens[1]`, each covering
  51.2 x 38.4 tiles (1024x768 px at 20 px per tile). The reference cuts between screens rather than scrolling.
  A smooth-scrolling camera clamped to the room bounds also works for an original game.
- If your screen is a different size, scale the tile size rather than the room. Rooms are designed around a
  one-screen 48x35 core.

## Streaming

- Keep the current room and its neighbours loaded, as rooms are small. Simulate off-screen creatures abstractly:
  each creature has a room and a den, and moves along the region graph on a timer rather than through tiles.
- Region changes happen only at gate rooms. Load the next region's graph there.

## Timer

- Run the cycle in ticks (40 per second in the reference) and save the tick count, not wall time.
- Drive the music, light and HUD from `approach = inverseLerp(0, warningTicks, ticksLeft)`.
- On rain hit, apply each room's danger type. A shelter with enough food ends the cycle: save, sleep, then
  respawn the dens.
