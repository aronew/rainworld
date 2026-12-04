// Per-district art direction for the silhouette kits: near-black masses with a thin tinted rim, standing in front of one hue of lit fog.
// `sil` colours are [r, g, b]; the legacy fields (0xRRGGBB) feed the prop painters, which now draw everything as dark shapes.
const h = c => (Math.min(255, c[0] | 0) << 16) | (Math.min(255, c[1] | 0) << 8) | Math.min(255, c[2] | 0);
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function biome(name, o) { const { ink, rim, atmo, fog, accent } = o, shade = k => h(mix(ink, rim, k));
  return { name,
    sil: { ink, rim, fog, atmo, accent, strand: mul(ink, 0.92), sky: [mix(atmo, ink, 0.22), mix(atmo, fog, 0.3), mix(atmo, fog, 0.12)], veil: o.veil ?? 0.2 },
    // props: pipes, stone, rubble and growth are all cut from the same dark cloth as the terrain
    brick: [shade(0.16), shade(0.1), shade(0.24), shade(0.05)], mortar: h(ink), plaster: [shade(0.3), shade(0.22), shade(0.38)],
    cap: [shade(0.42), shade(0.3), shade(0.6)], capDark: shade(0.08), moss: [h(mul(rim, 0.9)), h(mul(rim, 0.65)), h(mix(rim, accent, 0.35)), h(mul(rim, 0.45))],
    void: h(mul(ink, 0.7)), metal: [shade(0.2), shade(0.42), shade(0.04), shade(0.3)], map: h(mix(rim, fog, 0.35)),
    fog: h(fog), water: o.water, ambient: 0xcacaca, ambientDark: 0xa2a2a6, lamp: o.lamp ?? 0xffb45c,
    grade: { lift: [0, 0, 0], gain: [1, 1, 1], sat: 1.0, contrast: 1.03 }, rain: o.rain, drips: o.drips }; }

export const BIOMES = {
  veins: biome('The Brick Veins', { ink: [19, 18, 16], rim: [100, 96, 65], atmo: [68, 71, 42], fog: [169, 174, 148], accent: [176, 204, 76],
    water: { shallow: 0x5f7a52, deep: 0x141c14, foam: 0xd6dcbc }, rain: 0.0, drips: 1.0 }),
  overflow: biome('The Overflow Works', { ink: [23, 16, 22], rim: [91, 60, 58], atmo: [80, 60, 63], fog: [194, 174, 177], accent: [214, 150, 132],
    water: { shallow: 0x7a5c62, deep: 0x1c1216, foam: 0xe4d2d2 }, rain: 0.6, drips: 1.0 }),
  pump: biome('The Deep Pump', { ink: [21, 14, 30], rim: [72, 61, 83], atmo: [63, 64, 78], fog: [185, 191, 200], accent: [150, 176, 214],
    water: { shallow: 0x55627a, deep: 0x10121c, foam: 0xd4dae6 }, rain: 0.35, drips: 1.2, lamp: 0xffa850 }),
  line: biome('The Drowned Line', { ink: [19, 21, 20], rim: [58, 71, 60], atmo: [45, 71, 62], fog: [155, 176, 169], accent: [132, 206, 150],
    water: { shallow: 0x3f7a6a, deep: 0x0c1c18, foam: 0xcfe6dc }, rain: 0.0, drips: 1.4 }),
  walls: biome('The Walls Between', { ink: [25, 16, 29], rim: [93, 77, 98], atmo: [61, 50, 67], fog: [192, 186, 199], accent: [200, 164, 214],
    water: { shallow: 0x62587a, deep: 0x15101c, foam: 0xdcd6e6 }, rain: 0.5, drips: 0.4, lamp: 0xffc070 }),
  gardens: biome('The High Gardens', { ink: [15, 16, 14], rim: [67, 71, 52], atmo: [78, 88, 54], fog: [177, 184, 160], accent: [196, 222, 92],
    water: { shallow: 0x6a7a52, deep: 0x161c12, foam: 0xdee6c8 }, rain: 1.0, drips: 0.2, lamp: 0xffc878 }),
};
