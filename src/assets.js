// Loads the supplied sprite sheets: the rat, its slash overlays, dust, magic and water effects.
import { Sheet, loadSheet } from './sprites.js';
import { loadTexture } from './render/renderer.js';

export const PALETTES = ['Bone', 'Frost', 'Ember', 'Dream', 'Void'];
const SLASH = { Attack1: 8, Attack2: 5, Attack3: 10, DownAttack: 7, JumpAttack: 9, UpAttack: 8, HeavyAttack: 11, Grapple: 8, WallSlide: 5, CastBasic: 14 };
export const FX = {
  dustJump: 'assets/fx/Neutral_Dust/Rat_VFX_Neutral_Dust_Jump_32x18_6f.png', dustLand: 'assets/fx/Neutral_Dust/Rat_VFX_Neutral_Dust_Land_44x16_7f.png', dustDash: 'assets/fx/Neutral_Dust/Rat_VFX_Neutral_Dust_Dash_40x20_7f.png',
  ring: p => `assets/fx/${p}/Dust/Rat_VFX_${p}_AirJump_Ring_32x16_7f.png`,
  aura: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Aura_Loop_40x48_16f.png`, gather: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Charge_Gather_48x48_10f.png`, chargeLoop: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Charge_Loop_48x48_8f.png`,
  release: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Charge_Release_48x48_6f.png`, releaseBig: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Charge_Release_Big_48x48_6f.png`, burst: p => `assets/fx/${p}/Magic/Rat_VFX_${p}_Power_Burst_64x64_10f.png`,
  arrow: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Arrow_Projectile_28x8_3f.png`, arrowHit: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Arrow_Impact_24x24_4f.png`, arrowRelease: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Arrow_Release_16x16_3f.png`,
  hit: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Basic_Impact_32x32_7f.png`, hitBig: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Big_Impact_56x56_8f.png`, hitSmall: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Rapid_Impact_16x16_5f.png`,
  bolt: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Big_Projectile_40x24_6f.png`, boltMuzzle: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Big_Muzzle_40x40_6f.png`, boltSmall: p => `assets/fx/${p}/Shots/Rat_VFX_${p}_Shot_Basic_Projectile_24x12_4f.png`,
  splashIn: 'assets/water/entry_splash_64x64_8f.png', splashOut: 'assets/water/exit_splash_64x64_8f.png', ripple: 'assets/water/ripple_burst_64x64_8f.png', drip: 'assets/water/drip_impact_64x64_8f.png',
  rainHit: 'assets/rain/RainConcreteImpact_32x24_6f.png', rainWater: 'assets/rain/RainWaterImpact_32x24_6f.png',
};
export function fxUrls() { const out = []; for (const k in FX) { const v = FX[k]; if (typeof v === 'string') out.push(v); else for (const p of PALETTES) out.push(v(p)); } return out; }

export async function loadAssets() {
  const A = { rat: {}, slash: {}, manifest: null };
  A.manifest = await (await fetch('assets/rat/manifest.json')).json();
  const jobs = [];
  for (const [name, def] of Object.entries(A.manifest.anims)) jobs.push(Sheet.load('assets/rat/' + def.sheet, A.manifest.frame[0], A.manifest.frame[1], def.frames).then(s => { A.rat[name] = s; }));
  for (const p of PALETTES) { A.slash[p] = {}; for (const [name, n] of Object.entries(SLASH)) jobs.push(Sheet.load(`assets/fx/slash/${p}/Rat_${name}_FX_FX_384x192_${n}f.png`, 384, 192, n).then(s => { A.slash[p][name] = s; }).catch(() => {})); }
  await Promise.all(jobs); return A;
}
