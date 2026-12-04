// Shared constants. One world unit is one kit tile; the art is authored at 32 px per tile.
export const TILE = 32;
export const VIEW_W = 1280, VIEW_H = 720;              // internal pixel resolution: 40 x 22.5 tiles, so the rat stays small in a big world (as in the mockups)
export const VIEW_TW = VIEW_W / TILE, VIEW_TH = VIEW_H / TILE;
export const CHUNK = 16;                                // terrain art is painted in 16x16-tile chunks (512 px)

// Movement, in tiles and seconds. Jump numbers reproduce the envelope the world was cut to:
// jump 5.86 high, walk-jump 5.4 wide, run-jump 7.5, run-jump + dash 10.3, double jump +5.1.
export const MOVE = {
  gravity: 60, maxFall: 30,
  walk: 6.0, run: 8.25, groundAccel: 90, airAccel: 60, friction: 80,
  jumpSpeed: 23.0, jumpGravity: 49, hangSpeed: 2.2, hangGravity: 0.7, coyote: 0.1, buffer: 0.12,
  doubleJumpSpeed: 22.1,
  dashSpeed: 28, dashTime: 0.1, dashCooldown: 0.425,
  wallSlideSpeed: 5.5, wallKickX: 9.5, wallKickY: 20.5, wallLock: 0.16,
  climbSpeed: 5.2, climbLeapY: 15.6, climbLeapX: 6.5,
  swimSpeed: 4.6, swimHopY: 24.5, swimHopMin: 15, wadeSlow: 0.85,
  grappleRange: 13, grappleSpeed: 34, grappleFlingX: 14, grappleFlingY: 13,
  pogo: 13, invuln: 1.0,
};
export const RAT = { hw: 0.42, h: 1.1, k: 1.5 };   // k: how much larger the rat is drawn than its original 128x96 cell               // collider half width and height
export const NEEDLE = [5, 9, 13, 17, 21];               // melee damage by upgrade level
