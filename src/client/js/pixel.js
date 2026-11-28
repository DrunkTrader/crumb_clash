// Circles made of whole-pixel rows. A circle of radius r covers exactly 2r rows
// and at most 2r columns, so what is drawn matches the round hitbox.

const tables = [];

// Half width of every row, top to bottom.
const halves = (radius) => {
    let table = tables[radius];
    if (!table) {
        table = tables[radius] = new Int16Array(radius * 2);
        for (let i = 0; i < table.length; i++) {
            const y = i - radius + 0.5;
            table[i] = Math.round(Math.sqrt(radius * radius - y * y));
        }
    }
    return table;
};

// `height` is that of the target, so that rows off it are skipped.
const fillCircle = (g, cx, cy, radius, height) => {
    const table = halves(radius);
    const top = cy - radius;
    const first = Math.max(0, -top);
    const last = Math.min(table.length, height - top);
    for (let i = first; i < last; i++) {
        g.fillRect(cx - table[i], top + i, table[i] * 2, 1);
    }
};

// The part of a circle also covered by the same circle moved up by `lift`.
const fillLit = (g, cx, cy, radius, lift, height) => {
    const table = halves(radius);
    const top = cy - radius;
    const first = Math.max(0, -top);
    const last = Math.min(table.length - lift, height - top);
    for (let i = first; i < last; i++) {
        const half = Math.min(table[i], table[i + lift]);
        g.fillRect(cx - half, top + i, half * 2, 1);
    }
};

module.exports = {
    halves,
    fillCircle,
    fillLit
};
