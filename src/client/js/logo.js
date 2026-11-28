// Crumb Clash's logo: three cells crowded together over the game's own block
// lettering. It is a list of coloured rectangles on a square grid, so that the
// menu and the PNG export draw exactly the same thing.

const { halves } = require('./pixel');
const { squares } = require('./lettering');

const SIZE = 256; // 1024 is four times this
const INK = '#1d2226';
const CELLS = {
    marigold: ['#f2a007', '#b06f00', '#ffd266'],
    tomato: ['#e4572e', '#a83a1c', '#ff9a73'],
    teal: ['#1fae98', '#0d776a', '#7fe0cd']
};

// One cell in 2x2 blocks. `cx`, `cy` and `r` are in blocks; `look` is -1 or 1.
const cell = (put, cx, cy, r, [base, shade, light], look) => {
    const disc = (radius, color, lift = 0) => {
        const table = halves(radius);
        for (let i = 0; i < table.length - lift; i++) {
            const half = Math.min(table[i], table[i + lift]);
            put(cx - half, cy - radius + i, half * 2, 1, color);
        }
    };
    disc(r, INK);
    disc(r - 1, shade);
    disc(r - 1, base, 2);
    put(cx - r + 4, cy - 5, 2, 3, light);
    put(cx - r + 6, cy - 7, 2, 2, light);
    for (const left of [cx - 7, cx + 2]) {
        put(left - 1, cy - 8, 7, 8, INK);
        put(left, cy - 7, 5, 6, '#ffffff');
        put(left + (look > 0 ? 2 : 1), cy - 5, 2, 3, INK);
    }
    put(cx - 3, cy + 4, 6, 1, INK);
    put(cx - 4, cy + 3, 1, 1, INK);
    put(cx + 3, cy + 3, 1, 1, INK);
};

// The three cells alone: 88 by 82 in the logo's units, from (0, 0).
const markRects = () => {
    const rects = [];
    const put = (x, y, w, h, color) => rects.push([x * 2, y * 2, w * 2, h * 2, color]);
    // Far enough apart that no cell cuts another's eyes or mouth.
    cell(put, 22, 12, 12, CELLS.marigold, 1);
    cell(put, 12, 29, 12, CELLS.tomato, 1);
    cell(put, 32, 29, 12, CELLS.teal, -1);
    return rects;
};

const MARK_WIDTH = 88;
const MARK_HEIGHT = 82;

const logoRects = () => {
    const rects = [];
    const put = (x, y, w, h, color) => rects.push([x, y, w, h, color]);
    put(0, 0, SIZE, SIZE, '#12686a');
    // Uneven ground patches, in the manner of the arena floor.
    for (const [x, y, w, h] of [[16, 24, 40, 16], [32, 40, 24, 8], [200, 16, 32, 24], [192, 120, 48, 16],
        [8, 128, 24, 32], [216, 200, 32, 16], [16, 224, 48, 16], [120, 8, 24, 8]]) put(x, y, w, h, '#17777a');
    put(0, 0, SIZE, 8, INK);
    put(0, SIZE - 8, SIZE, 8, INK);
    put(0, 0, 8, SIZE, INK);
    put(SIZE - 8, 0, 8, SIZE, INK);
    // The mark at one and a half times: its coordinates are all even.
    const inset = (SIZE - MARK_WIDTH * 1.5) / 2;
    markRects().forEach(([x, y, w, h, color]) => put(x * 1.5 + inset, y * 1.5 + 22, w * 1.5, h * 1.5, color));
    const line = (text, scale, top, color) => {
        const left = Math.round((SIZE - (text.length * 6 - 1) * scale) / 2);
        const blocks = squares(text);
        const draw = (dx, dy, fill) => blocks.forEach(([x, y]) =>
            put(left + x * scale + dx, top + y * scale + dy, scale + 2, scale, fill));
        for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [4, 4], [-4, 4], [4, 8], [0, 8]]) draw(dx, dy, INK);
        draw(0, 0, color);
    };
    line('CRUMB', 5, 152, '#fff7e3');
    line('CLASH', 4, 200, '#ffd266');
    return rects;
};

module.exports = {
    SIZE,
    MARK_WIDTH,
    MARK_HEIGHT,
    markRects,
    logoRects
};
