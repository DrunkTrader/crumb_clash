// The pictures on the menus: the arena's ground behind them, the logo mark,
// arena crests and small state pictures. All drawn by code.

const ground = require('./ground');
const logo = require('./logo');
const { biomeFor } = require('./biome');
const { crestFor, WIDTH, HEIGHT } = require('./crest');

const INK = '#1d2226';

const pixelCanvas = (width, height, className) => {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    result.className = 'pixels ' + className;
    return result;
};

const paintRows = (rows, colors) => {
    const result = pixelCanvas(rows[0].length, rows.length, '');
    const g = result.getContext('2d');
    for (let y = 0; y < rows.length; y++) {
        for (let x = 0; x < rows[y].length; x++) {
            const color = colors ? colors[rows[y][x]] : rows[y][x];
            if (!color) continue;
            g.fillStyle = color;
            g.fillRect(x, y, 1, 1);
        }
    }
    return result;
};

// Lays the arena's own ground behind a scrolling page, at the game's scale.
const backdrop = (element, arenaId) => {
    const biome = biomeFor(arenaId);
    element.dataset.biome = biome;
    element.style.backgroundImage = 'url(' + ground.propTile(biome).toDataURL() + '), url(' +
        ground.baseTile(biome).toDataURL() + ')';
};

// `size` is the CSS pixels to one crest pixel.
const crest = (arenaId, size, label) => {
    const result = paintRows(crestFor(arenaId).rows);
    result.classList.add('crest');
    result.style.width = WIDTH * size + 'px';
    result.style.height = HEIGHT * size + 'px';
    if (label) {
        result.setAttribute('role', 'img');
        result.setAttribute('aria-label', label);
    } else result.setAttribute('aria-hidden', 'true');
    return result;
};

const mark = () => {
    const result = pixelCanvas(logo.MARK_WIDTH, logo.MARK_HEIGHT, 'mark');
    const g = result.getContext('2d');
    logo.markRects().forEach(([x, y, w, h, color]) => {
        g.fillStyle = color;
        g.fillRect(x, y, w, h);
    });
    result.setAttribute('aria-hidden', 'true');
    return result;
};

// State pictures, one character to a pixel.
const COLORS = { '#': INK, w: '#fffaf0', y: '#ffd266', r: '#e4572e', t: '#1fae98', g: '#a8b0b2' };
const ART = {
    // An empty shield with a question.
    missing: [
        '###############',
        '#ggggggggggggg#',
        '#ggg#######ggg#',
        '#gg##ggggg##gg#',
        '#gggggggggg##g#',
        '#ggggggggg##gg#',
        '#ggggggg###ggg#',
        '#gggggg##ggggg#',
        '#gggggg##ggggg#',
        '#ggggggggggggg#',
        '#gggggg##ggggg#',
        '#gggggg##ggggg#',
        '.#ggggggggggg#.',
        '..##ggggggg##..',
        '....##ggg##....',
        '......###......'
    ],
    // Signal bars, crossed out.
    unplugged: [
        'r...r.........###',
        '.r.r..........#g#',
        '..r...........#g#',
        '.r.r......###.#g#',
        'r...r.....#g#.#g#',
        '..........#g#.#g#',
        '......###.#g#.#g#',
        '......#g#.#g#.#g#',
        '..###.#g#.#g#.#g#',
        '..#t#.#g#.#g#.#g#',
        '..###.###.###.###'
    ],
    // A door with an arrow leading out.
    door: [
        '########........',
        '#yyyyyy#........',
        '#yyyyyy#....#...',
        '#yyyyyy#....##..',
        '#yyyyyy#.######.',
        '#yyyy##y.#######',
        '#yyyy##y.######.',
        '#yyyyyy#....##..',
        '#yyyyyy#....#...',
        '#yyyyyy#........',
        '#yyyyyy#........',
        '########........'
    ],
    coin: [
        '...######...',
        '..#yyyyyy#..',
        '.#yyywwyyy#.',
        '#yyywyyyyyy#',
        '#yyy####yyy#',
        '#yy#yyyy#yy#',
        '#yy#yyyy#yy#',
        '#yyy####yyy#',
        '#yyyyyyyyyy#',
        '.#yyyyyyyy#.',
        '..#yyyyyy#..',
        '...######...'
    ],
    lock: [
        '...####...',
        '..#....#..',
        '..#....#..',
        '..#....#..',
        '##########',
        '#yyyyyyyy#',
        '#yyy##yyy#',
        '#yyy##yyy#',
        '#yyyy#yyy#',
        '##########'
    ],
    // A small cell, flattened and cross-eyed.
    eaten: [
        '....########....',
        '..##rrrrrrrr##..',
        '.#rrrrrrrrrrrr#.',
        '#rr#r#rrrr#r#rr#',
        '#rrr#rrrrrr#rrr#',
        '#rr#r#rrrr#r#rr#',
        '#rrrrrrrrrrrrrr#',
        '#rrrrr####rrrrr#',
        '.#rrr#rrrr#rrr#.',
        '..############..'
    ],
    // An empty podium with a flag waiting on top.
    podium: [
        '.........##rrrr.....',
        '.........##rrrr.....',
        '.........##.........',
        '.......######.......',
        '.......#yyyy#.......',
        '########yyyy#.......',
        '#wwwwww#yyyy#.......',
        '#wwwwww#yyyy########',
        '#wwwwww#yyyy#tttttt#',
        '####################'
    ]
};

const art = (name, size) => {
    const result = paintRows(ART[name], COLORS);
    result.classList.add('art');
    result.style.width = result.width * size + 'px';
    result.style.height = result.height * size + 'px';
    result.setAttribute('aria-hidden', 'true');
    return result;
};

// A row of blocks for work under way. With `done`, that many are filled and
// they stand still; without, they march.
const progress = (total = 5, done) => {
    const result = document.createElement('span');
    result.className = done === undefined ? 'progress marching' : 'progress';
    result.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < total; i++) {
        const block = document.createElement('i');
        if (done !== undefined && i < done) block.className = 'done';
        result.append(block);
    }
    return result;
};

module.exports = {
    backdrop,
    crest,
    mark,
    art,
    progress
};
