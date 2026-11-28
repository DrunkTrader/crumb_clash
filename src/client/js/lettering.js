// Crumb Clash's own block lettering and button pictures, for titles and
// buttons. No font file is involved. The words stay in the page as text for
// screen readers. Nothing here touches the page until it is called.

// Five columns by seven rows; each number is one row, high bit on the left.
const GLYPHS = {
    A: [14, 17, 17, 31, 17, 17, 17],
    B: [30, 17, 17, 30, 17, 17, 30],
    C: [14, 17, 16, 16, 16, 17, 14],
    D: [30, 17, 17, 17, 17, 17, 30],
    E: [31, 16, 16, 30, 16, 16, 31],
    F: [31, 16, 16, 30, 16, 16, 16],
    G: [14, 17, 16, 23, 17, 17, 14],
    H: [17, 17, 17, 31, 17, 17, 17],
    I: [14, 4, 4, 4, 4, 4, 14],
    J: [7, 2, 2, 2, 2, 18, 12],
    K: [17, 18, 20, 24, 20, 18, 17],
    L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17],
    N: [17, 25, 21, 19, 17, 17, 17],
    O: [14, 17, 17, 17, 17, 17, 14],
    P: [30, 17, 17, 30, 16, 16, 16],
    Q: [14, 17, 17, 17, 21, 18, 13],
    R: [30, 17, 17, 30, 20, 18, 17],
    S: [15, 16, 16, 14, 1, 1, 30],
    T: [31, 4, 4, 4, 4, 4, 4],
    U: [17, 17, 17, 17, 17, 17, 14],
    V: [17, 17, 17, 17, 17, 10, 4],
    W: [17, 17, 17, 21, 21, 21, 10],
    X: [17, 17, 10, 4, 10, 17, 17],
    Y: [17, 17, 10, 4, 4, 4, 4],
    Z: [31, 1, 2, 4, 8, 16, 31],
    0: [14, 17, 19, 21, 25, 17, 14],
    1: [4, 12, 4, 4, 4, 4, 14],
    2: [14, 17, 1, 2, 4, 8, 31],
    3: [30, 1, 1, 14, 1, 1, 30],
    4: [2, 6, 10, 18, 31, 2, 2],
    5: [31, 16, 30, 1, 1, 17, 14],
    6: [6, 8, 16, 30, 17, 17, 14],
    7: [31, 1, 2, 4, 8, 8, 8],
    8: [14, 17, 17, 14, 17, 17, 14],
    9: [14, 17, 17, 15, 1, 2, 12],
    '.': [0, 0, 0, 0, 0, 12, 12],
    ',': [0, 0, 0, 0, 12, 4, 8],
    '!': [4, 4, 4, 4, 4, 0, 4],
    '?': [14, 17, 1, 2, 4, 0, 4],
    '-': [0, 0, 0, 14, 0, 0, 0],
    ':': [0, 12, 12, 0, 12, 12, 0],
    "'": [4, 4, 8, 0, 0, 0, 0],
    '(': [2, 4, 8, 8, 8, 4, 2],
    ')': [8, 4, 2, 2, 2, 4, 8]
};

const supports = (text) => [...text.toUpperCase()].every((letter) => letter === ' ' || letter === '\u00a0' || Boolean(GLYPHS[letter]));

// The filled squares of a word, in letter units: [x, y] pairs.
const squares = (text) => {
    const result = [];
    [...text.toUpperCase()].forEach((letter, i) => {
        (GLYPHS[letter] || []).forEach((bits, y) => {
            for (let x = 0; x < 5; x++) {
                if (bits & (16 >> x)) result.push([i * 6 + x, y]);
            }
        });
    });
    return result;
};

// Pictures for the two action buttons, one character per pixel:
// # outline and arrow, o cell, w eye.
const CELL = [
    '..#####..',
    '.#ooooo#.',
    '#ooooooo#',
    '#wwoowwo#',
    '#w#oow#o#',
    '#ooooooo#',
    '#ooooooo#',
    '.#ooooo#.',
    '..#####..'
];
const PELLET = [
    '.###.',
    '#ooo#',
    '#ooo#',
    '#ooo#',
    '.###.'
];
const ARROW = [
    '..#...',
    '..##..',
    '#####.',
    '######',
    '#####.',
    '..##..',
    '..#...'
];

// Pictures side by side, each centred on the tallest, one column apart.
const beside = (...parts) => {
    const height = Math.max(...parts.map((part) => part.length));
    return Array.from({ length: height }, (_, y) => parts.map((part) => {
        const row = part[y - ((height - part.length) >> 1)];
        return row || '.'.repeat(part[0].length);
    }).join('.'));
};

const ICONS = {
    // A cell, an arrow, and its twin thrown forward.
    split: { rows: beside(CELL, ARROW, CELL), cell: '#e4572e' },
    // A cell throwing out a small pellet.
    eject: { rows: beside(CELL, ARROW, PELLET), cell: '#22a6d8' }
};

const canvas = (columns, rows, size) => {
    const result = document.createElement('canvas');
    result.width = columns * size;
    result.height = rows * size;
    result.setAttribute('aria-hidden', 'true');
    result.className = 'pixels';
    return result;
};

const SVG = 'http://www.w3.org/2000/svg';

// One word as a drawing. It takes the colour of the text around it unless given one.
const word = (text, size, color = 'currentColor') => {
    const columns = text.length * 6 - 1;
    const result = document.createElementNS(SVG, 'svg');
    result.setAttribute('viewBox', '0 0 ' + columns + ' 7');
    result.setAttribute('width', columns * size);
    result.setAttribute('height', 7 * size);
    result.setAttribute('shape-rendering', 'crispEdges');
    result.setAttribute('aria-hidden', 'true');
    result.setAttribute('focusable', 'false');
    result.setAttribute('class', 'pixels');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', squares(text).map(([x, y]) => 'M' + x + ' ' + y + 'h1v1h-1z').join(''));
    path.setAttribute('fill', color);
    result.append(path);
    return result;
};

const icon = (name, size) => {
    const { rows, cell } = ICONS[name];
    const colors = { '#': '#1d2226', o: cell, w: '#ffffff' };
    const result = document.createElement('canvas');
    result.width = rows[0].length * size;
    result.height = rows.length * size;
    result.setAttribute('aria-hidden', 'true');
    result.className = 'pixels';
    const g = result.getContext('2d');
    rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
            if (!colors[row[x]]) continue;
            g.fillStyle = colors[row[x]];
            g.fillRect(x * size, y * size, size, size);
        }
    });
    return result;
};

const spoken = (text) => {
    const span = document.createElement('span');
    span.className = 'spoken';
    span.textContent = text;
    return span;
};

// The nodes showing `text` in block letters, wrapping between words.
const nodes = (text, size) => {
    if (!supports(text)) return [document.createTextNode(text)];
    const letters = document.createElement('span');
    letters.className = 'letters';
    letters.setAttribute('aria-hidden', 'true');
    letters.style.columnGap = size * 5 + 'px';
    letters.style.rowGap = size * 3 + 'px';
    letters.append(...text.split(' ').filter(Boolean).map((part) => word(part, size)));
    return [letters, spoken(text)];
};

// Writes `text` on an element in block letters of its data-pixel size. Use this,
// never textContent, to change such an element.
const setText = (element, text) => {
    element.dataset.pixel = element.dataset.pixel || '2';
    element.replaceChildren(...nodes(text, Number(element.dataset.pixel)));
};

// Replaces the text of every element carrying data-pixel with block letters.
const apply = (root) => {
    root.querySelectorAll('[data-pixel]').forEach((element) => {
        const picture = element.dataset.icon;
        setText(element, element.textContent.trim());
        if (picture) element.prepend(icon(picture, 3));
    });
};

module.exports = {
    GLYPHS,
    ICONS,
    supports,
    squares,
    word,
    spoken,
    setText,
    apply
};
