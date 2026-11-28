// Every arena's pixel crest. It follows from the arena id alone, in the colours
// of that arena's biome, so the same link always carries the same shield. The
// design is plain data (no canvas), so that it can be tested.

const { biomeFor, hashId } = require('./biome');

const WIDTH = 17;
const HEIGHT = 19;
const INK = '#1d2226';

// Two field colours and the colour of the charge on them.
const TINCTURES = {
    grass: [['#4f8a37', '#3b6e2c', '#fdf6d8'], ['#91c065', '#6fa648', '#fffaf0'],
        ['#c79a2e', '#a47b1f', '#fffaf0'], ['#8a5a33', '#6c4325', '#d6ef9a']],
    sand: [['#e9c46a', '#cf9f45', '#fffaf0'], ['#c97a52', '#a65c38', '#ffe9b0'],
        ['#2f8f9d', '#1f6f7c', '#ffe9b0'], ['#e8d29a', '#c9ab6e', '#e4572e']],
    snow: [['#4d86b0', '#376a91', '#ffffff'], ['#a9d3e4', '#80b3ca', '#ffffff'],
        ['#55898e', '#3d6c71', '#eef5f7'], ['#dfeaef', '#b4ccda', '#2d67c9']],
    night: [['#1e333a', '#2b464e', '#8fe0ab'], ['#24606a', '#17434b', '#f6ee63'],
        ['#3d6a66', '#2c4f4c', '#fdf6d8'], ['#1b4286', '#142f60', '#8adcf7']]
};

// What a shield can carry: three for each biome and two for any. 9 by 9.
const CHARGES = {
    leaf: ['......###', '....#####', '...###.##', '..###.###', '..##.###.', '..#.###..', '..#.##...', '.#.......', '#........'],
    flower: ['...###...', '...###...', '###.#.###', '####.####', '###.#.###', '...###...', '...###...', '....#....', '....#....'],
    hills: ['.........', '.........', '..#......', '.###..#..', '.###.###.', '#########', '#########', '.........', '#########'],
    star: ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.'],
    sun: ['#...#...#', '.#.....#.', '...###...', '..#####..', '#.#####.#', '..#####..', '...###...', '.#.....#.', '#...#...#'],
    wave: ['.........', '.##...##.', '#..#.#..#', '....#....', '.........', '.##...##.', '#..#.#..#', '....#....', '.........'],
    pine: ['....#....', '...###...', '..#####..', '...###...', '..#####..', '.#######.', '#########', '....#....', '...###...'],
    flake: ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....'],
    peak: ['.........', '....#....', '...###...', '..#.#.#..', '..#####..', '.##.####.', '.#######.', '#########', '#########'],
    moon: ['...####..', '..###....', '.###.....', '.###.....', '.###.....', '.####...#', '..######.', '...####..', '.........'],
    mushroom: ['...###...', '.##.####.', '####.##.#', '#########', '...###...', '...###...', '...###...', '..#####..', '.........'],
    cells: ['...###...', '..#####..', '..#####..', '...###...', '.........', '.##...##.', '####.####', '####.####', '.##...##.'],
    key: ['..###....', '.#...#...', '.#...#...', '..###....', '...#.....', '...#.....', '...###...', '...#.....', '...##....']
};

const ANY = ['cells', 'key'];
const OWN = {
    grass: ['leaf', 'flower', 'hills'],
    sand: ['star', 'sun', 'wave'],
    snow: ['pine', 'flake', 'peak'],
    night: ['moon', 'mushroom', 'star']
};

// How the field is split into its two colours.
const DIVISIONS = [
    () => false,
    (x) => x > 8,
    (x, y) => y > 8,
    (x, y) => (x > 8) !== (y > 8),
    (x, y) => y > 16 - Math.abs(x - 8) - 4,
    (x, y) => y < 6,
    (x, y) => x + y > 17,
    (x) => x % 6 > 2
];

// Half the shield's width at each row, from the middle column.
const HALF = [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 7, 7, 6, 5, 4, 2, 1];

const inShield = (x, y) => y >= 0 && y < HEIGHT && Math.abs(x - 8) <= HALF[y];

const onEdge = (x, y) => !inShield(x - 1, y) || !inShield(x + 1, y) || !inShield(x, y - 1) || !inShield(x, y + 1);

// FNV's low bits are weak on their own; this stirs them before they are used.
const stir = (value) => {
    let h = value;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
};

// `arenaId` is what the page address asked for; null means the public arena.
const crestFor = (arenaId) => {
    const id = arenaId === null ? 'public' : arenaId;
    const biome = biomeFor(id);
    let seed = stir(hashId('crest:' + id));
    const pick = (count) => {
        const result = seed % count;
        seed = stir(seed + 0x9e3779b9);
        return result;
    };
    const charges = OWN[biome].concat(ANY);
    const charge = charges[pick(charges.length)];
    const division = pick(DIVISIONS.length);
    const colors = TINCTURES[biome][pick(TINCTURES[biome].length)];
    // Studs along the top, mirrored.
    const studs = pick(8);

    const [first, second, mark] = colors;
    const rows = Array.from({ length: HEIGHT }, () => new Array(WIDTH).fill(null));
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            if (!inShield(x, y)) continue;
            rows[y][x] = onEdge(x, y) ? INK : DIVISIONS[division](x, y) ? second : first;
        }
    }
    [4, 6, 8].forEach((x, i) => {
        if (!(studs & (1 << i))) return;
        rows[2][x] = rows[2][16 - x] = mark;
    });
    const cell = (x, y) => (CHARGES[charge][y] || '')[x] === '#';
    // An ink rim round the charge, so that it reads on either field colour.
    for (let y = -1; y <= 9; y++) {
        for (let x = -1; x <= 9; x++) {
            if (cell(x, y)) rows[y + 5][x + 4] = mark;
            else if (cell(x - 1, y) || cell(x + 1, y) || cell(x, y - 1) || cell(x, y + 1)) rows[y + 5][x + 4] = INK;
        }
    }
    return { biome, charge, division, colors, studs, width: WIDTH, height: HEIGHT, rows };
};

module.exports = {
    WIDTH,
    HEIGHT,
    TINCTURES,
    CHARGES,
    crestFor
};
