// Every picture in the game world, drawn by code once and then reused.

const { fillCircle, fillLit } = require('./pixel');

const INK = '#1d2226';

// The server's hue only picks one of these. Each has a shade and a light side.
const INKS = [
    { base: '#e4572e', shade: '#a83a1c', light: '#ff9a73' }, // tomato
    { base: '#f2a007', shade: '#b06f00', light: '#ffd266' }, // marigold
    { base: '#5fae2e', shade: '#3b761b', light: '#a5e36f' }, // leaf
    { base: '#12907f', shade: '#0a5c52', light: '#5fd1bd' }, // teal
    { base: '#22a6d8', shade: '#146e92', light: '#8adcf7' }, // sky
    { base: '#2d67c9', shade: '#1b4286', light: '#79a8f5' }, // cobalt
    { base: '#e0527e', shade: '#9c2e51', light: '#ff9db9' }, // raspberry
    { base: '#b0662f', shade: '#74401a', light: '#e3a468' } // clay
];

const inkIndex = (hue) => Math.floor(((hue % 360) + 360) % 360 / 360 * INKS.length);

const canvas = (width, height) => {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
};

const foodSprite = (ink, radius) => {
    const sprite = canvas(radius * 2, radius * 2);
    const g = sprite.getContext('2d');
    g.fillStyle = INKS[ink].shade;
    fillCircle(g, radius, radius, radius, radius * 2);
    g.fillStyle = INKS[ink].base;
    fillLit(g, radius, radius, radius, 1, radius * 2);
    g.fillStyle = INKS[ink].light;
    const dot = Math.max(1, Math.round(radius / 3));
    g.fillRect(radius - dot * 2 + 1, radius - dot * 2 + 1, dot, dot);
    return sprite;
};

// Ejected mass: an outlined nugget with a square heart, unlike food or a cell.
const massSprite = (ink, radius) => {
    const size = radius * 2;
    const sprite = canvas(size, size);
    const g = sprite.getContext('2d');
    g.fillStyle = INK;
    fillCircle(g, radius, radius, radius, size);
    g.fillStyle = INKS[ink].base;
    fillCircle(g, radius, radius, Math.max(1, radius - 1), size);
    g.fillStyle = INKS[ink].light;
    const heart = Math.max(1, Math.round(radius * 0.6));
    g.fillRect(radius - Math.floor(heart / 2), radius - Math.floor(heart / 2), heart, heart);
    return sprite;
};

// One palette for each biome, in BIOMES order: grass, sand, snow, night.
const BURRS = [
    { body: '#277052', lit: '#3f9a68', shade: '#17483a', tip: '#f6ee63' },
    { body: '#2f8f63', lit: '#52b878', shade: '#1d6047', tip: '#fff2b0' },
    { body: '#3d7ea8', lit: '#62a8cc', shade: '#27587c', tip: '#ffffff' },
    { body: '#2a6670', lit: '#3d8f8c', shade: '#1a444d', tip: '#a6f5c2' }
];

// A spiky burr in stepped blocks. Done once for each size and biome.
const burrSprite = (radius, biome) => {
    const colors = BURRS[biome];
    const spikes = 8;
    const block = radius >= 14 ? 2 : 1;
    const half = Math.ceil(radius * 1.12 / block);
    const sprite = canvas(half * 2 * block, half * 2 * block);
    const g = sprite.getContext('2d');
    // 1 along a spike, 0 half way between two.
    const along = (x, y) => Math.abs((Math.atan2(y, x) / (2 * Math.PI) + 1) * spikes % 1 * 2 - 1);
    const edge = (x, y) => radius * (0.7 + 0.42 * Math.pow(along(x, y), 1.7));
    // Block coordinates, counted from the centre.
    const inside = (i, j) => {
        const x = (i + 0.5) * block;
        const y = (j + 0.5) * block;
        return x * x + y * y <= edge(x, y) * edge(x, y);
    };
    const put = (i, j, color) => {
        g.fillStyle = color;
        g.fillRect((i + half) * block, (j + half) * block, block, block);
    };
    for (let i = -half; i < half; i++) {
        for (let j = -half; j < half; j++) {
            if (!inside(i, j)) continue;
            const x = (i + 0.5) * block;
            const y = (j + 0.5) * block;
            const distance = Math.sqrt(x * x + y * y);
            const slope = (x + y) / radius;
            let color = slope < -0.35 ? colors.lit : slope > 0.45 ? colors.shade : colors.body;
            // Pale spike ends only; stripes across the body made it shout.
            if (distance > radius * 0.84) color = colors.tip;
            if (!inside(i - 1, j) || !inside(i + 1, j) || !inside(i, j - 1) || !inside(i, j + 1)) color = INK;
            put(i, j, color);
        }
    }
    // A cluster of three seeds in the middle.
    for (let k = 0; k < 3; k++) {
        const angle = k * 2 * Math.PI / 3 - Math.PI / 2;
        const i = Math.round(Math.cos(angle) * radius * 0.2 / block - 0.5);
        const j = Math.round(Math.sin(angle) * radius * 0.2 / block - 0.5);
        put(i, j, colors.tip);
        put(i + 1, j + 1, INK);
    }
    return sprite;
};

// Builds on first use. The key is a number, so a cache hit allocates nothing.
const cached = (build) => {
    const made = new Map();
    return (a, b = 0) => {
        const key = a * 4096 + b;
        let sprite = made.get(key);
        if (!sprite) {
            sprite = build(a, b);
            made.set(key, sprite);
        }
        return sprite;
    };
};

module.exports = {
    INK,
    INKS,
    inkIndex,
    food: cached((radius, ink) => foodSprite(ink, radius)),
    mass: cached((radius, ink) => massSprite(ink, radius)),
    burr: cached(burrSprite)
};
