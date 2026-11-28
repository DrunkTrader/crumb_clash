// The ground of each biome, painted once into two tiles of different sizes. The
// lower one carries irregular patches, the upper one scattered props; because
// their repeats do not line up, no regular pattern shows. Props are muted and
// angular so that they do not pass for food.

const BASE_TILE = 224;
const PROP_TILE = 304;
const BLOCK = 4; // patches are stepped in blocks of this many pixels

// `colors` are those of the props.
const GROUNDS = {
    grass: {
        base: '#91c065', patches: ['#85b55a', '#9dca70'], speck: '#78a84f', edge: '#1d2226',
        colors: { d: '#5f9142', l: '#b9dd8a', p: '#e6eecb', y: '#c7a64a', s: '#a3ad93', t: '#77846c' }
    },
    sand: {
        base: '#e8d29a', patches: ['#dfc68a', '#efdcaa'], speck: '#cbae70', edge: '#1d2226',
        colors: { d: '#b59356', l: '#f9ecc4', p: '#d69470', y: '#ad6f4c', s: '#c2a577', t: '#9f855c' }
    },
    snow: {
        base: '#dfeaef', patches: ['#cfdfe9', '#eef5f7'], speck: '#b4ccda', edge: '#1d2226',
        colors: { d: '#6f9a9f', l: '#ffffff', p: '#a3c3d2', y: '#8f7f72', s: '#bad1dd', t: '#8fb2c2' }
    },
    night: {
        base: '#1e333a', patches: ['#192c33', '#243c42'], speck: '#33565c', edge: '#8fe0ab',
        colors: { d: '#3d6a66', l: '#79bd9d', p: '#4f8a88', y: '#8d9b94', s: '#3a5a61', t: '#2b464e' }
    }
};

// One character per pixel; letters name the biome's colours.
const PROPS = {
    grass: [
        // Tuft, flowers, stones.
        ['l...d...l', '.d..d..d.', '.dd.d.dd.', '..ddddd..'],
        ['.p.....', 'pyp....', '.p...p.', '.d..pyp', '.....p.', '.....d.'],
        ['..ssss....', '.sllsst...', 'sssssstt..', '.tttttt.ss', '.......stt']
    ],
    sand: [
        // Ripples, starfish, pebbles.
        ['....dddd........', '..ddlllldd......', 'ddll....lldd..dd', '..........lldd..'],
        ['....p....', '....p....', '...pyp...', 'ppppypppp', '..pypyp..', '..pp.pp..', '.pp...pp.'],
        ['.sss....', 'sllst...', '.ttt..ss', '.....stt']
    ],
    snow: [
        // Young pine, drift, tracks.
        ['.....l.....', '....lll....', '...dllld...', '....ddd....', '...lllld...', '..dddllld..', '.....d.....', '..lllllld..', '.dddddlldd.', 'ddddddddddd', '....yyy....', '..sssssss..'],
        ['.....llll.....', '...llllllll...', '.llllllllllll.', 'ppppppppppppss', '..ssssssssss..'],
        ['tt........', 'tt........', '....tt....', '....tt....', '........tt', '........tt']
    ],
    night: [
        // Mushroom, rocks, glow sprigs.
        ['..llll..', '.lpllpl.', 'llllpllp', '...yy...', '...yy...', '..dddd..'],
        ['....sss...', '..ssyssd..', '.sssssssd.', 'ssssttttts', '.tttttttt.'],
        ['...l.......', '..ldl......', '...l.......', '...d....l..', '.d.d...ldl.', '..dd....l..', '...d....d..']
    ]
};

// A small fixed random sequence, so a ground looks the same every time.
const sequence = (seed) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
};

// Smooth noise that wraps round at the tile's edge.
const noise = (random, size, spacing) => {
    const count = Math.round(size / spacing);
    const values = Array.from({ length: count * count }, random);
    const at = (x, y) => values[(y % count) * count + (x % count)];
    return (x, y) => {
        const u = x / size * count;
        const v = y / size * count;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const a = u - i;
        const b = v - j;
        return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
            (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
};

const canvas = (size) => {
    const result = document.createElement('canvas');
    result.width = result.height = size;
    return result;
};

const baseTile = (biome) => {
    const { base, patches, speck } = GROUNDS[biome];
    const tile = canvas(BASE_TILE);
    const g = tile.getContext('2d');
    const random = sequence(11 + biome.length * 131 + biome.charCodeAt(0));
    const broad = noise(random, BASE_TILE, 45);
    const fine = noise(random, BASE_TILE, 16);
    g.fillStyle = base;
    g.fillRect(0, 0, BASE_TILE, BASE_TILE);
    for (let x = 0; x < BASE_TILE; x += BLOCK) {
        for (let y = 0; y < BASE_TILE; y += BLOCK) {
            const value = broad(x, y) * 0.7 + fine(x, y) * 0.3;
            if (value > 0.38 && value < 0.62) continue;
            g.fillStyle = patches[value <= 0.38 ? 0 : 1];
            g.fillRect(x, y, BLOCK, BLOCK);
        }
    }
    g.fillStyle = speck;
    for (let i = 0; i < 150; i++) {
        g.fillRect(Math.floor(random() * BASE_TILE), Math.floor(random() * BASE_TILE), i % 4 ? 1 : 2, 1);
    }
    return tile;
};

const propTile = (biome) => {
    const { colors } = GROUNDS[biome];
    const props = PROPS[biome];
    const tile = canvas(PROP_TILE);
    const g = tile.getContext('2d');
    const random = sequence(29 + biome.length * 57 + biome.charCodeAt(1));
    // At most one prop in each square of a 6 by 6 grid, kept inside the tile.
    const room = PROP_TILE / 6;
    for (let i = 0; i < 36; i++) {
        if (random() < 0.2) continue;
        const rows = props[Math.floor(random() * props.length)];
        const left = Math.floor((i % 6) * room + random() * (room - 17));
        const top = Math.floor(Math.floor(i / 6) * room + random() * (room - 13));
        rows.forEach((row, y) => {
            for (let x = 0; x < row.length; x++) {
                const color = colors[row[x]];
                if (!color) continue;
                g.fillStyle = color;
                g.fillRect(left + x, top + y, 1, 1);
            }
        });
    }
    return tile;
};

module.exports = {
    BASE_TILE,
    PROP_TILE,
    GROUNDS,
    baseTile,
    propTile
};
