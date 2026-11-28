// Names and mass, drawn at the screen's own resolution so that they stay sharp.
// Names are only ever painted as text.

const { INK } = require('./sprites');
const { badgeSpace, chooseSpot, layoutLabel, ownSpot } = require('./label-layout');

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MAX_DENSITY = 3;
const CACHED_WIDTHS = 600;
const SPILL = 6; // outline and descenders reach this far past a label

const createLabels = (canvas) => {
    const g = canvas.getContext('2d');
    const fonts = [];
    const widths = new Map();
    // What was painted last frame, so that only that much is cleared.
    const painted = [];
    let paintedCount = 0;
    let width = 0;
    let height = 0;
    let density = 1;
    const layout = {};
    const target = {};
    const edges = {};
    // This frame's cells in screen pixels, and the label boxes taken so far.
    const circles = [];
    const circlePool = [];
    const placed = [];
    let placedCount = 0;
    // Where the faces are, for the one label that must be shown.
    const faces = [];
    const view = {};
    const lastOwn = {};
    let cells = [];

    const fit = (screen) => {
        const ratio = Math.min(MAX_DENSITY, window.devicePixelRatio || 1);
        if (screen.width !== width || screen.height !== height || ratio !== density) {
            width = screen.width;
            height = screen.height;
            density = ratio;
            canvas.width = Math.round(width * density);
            canvas.height = Math.round(height * density);
            paintedCount = 0;
        }
    };

    const font = (size) => fonts[size] || (fonts[size] = '800 ' + size + 'px ' + FONT);

    const measure = (text, size) => {
        const key = size + '|' + text;
        let found = widths.get(key);
        if (found === undefined) {
            if (widths.size >= CACHED_WIDTHS) widths.clear();
            g.font = font(size);
            found = g.measureText(text).width;
            widths.set(key, found);
        }
        return found;
    };

    // Text starts on a whole device pixel.
    const snap = (value) => Math.round(value * density) / density;

    const write = (text, size, x, y) => {
        g.font = font(size);
        g.lineWidth = size < 14 ? 3 : 4;
        g.strokeText(text, snap(x), snap(y));
        g.fillText(text, snap(x), snap(y));
    };

    // Marks a signed-in name: a white tile with a tick. Guests cannot type it.
    const badge = (x, y, size) => {
        const unit = Math.max(1, Math.round(size / 7));
        const side = unit * 7;
        const left = Math.round(x);
        const top = Math.round(y - side / 2);
        g.fillStyle = INK;
        g.fillRect(left - unit, top - unit, side + unit * 2, side + unit * 2);
        g.fillStyle = '#ffffff';
        g.fillRect(left, top, side, side);
        g.fillStyle = INK;
        for (let i = 0; i < 5; i++) {
            g.fillRect(left + unit * (i + 1), top + unit * (i < 2 ? 3 + i : 5 - i), unit, unit * 2);
        }
        g.fillStyle = '#ffffff';
    };

    const remember = (x, y, w, h) => {
        const box = painted[paintedCount] || (painted[paintedCount] = {});
        box.x = x;
        box.y = y;
        box.w = w;
        box.h = h;
        paintedCount++;
    };

    // `list` and `bounds` are in buffer pixels; `scale` turns them into screen
    // pixels.
    const draw = (list, scale, showMass, bounds) => {
        cells = list;
        g.setTransform(density, 0, 0, density, 0, 0);
        for (let i = 0; i < paintedCount; i++) {
            const box = painted[i];
            g.clearRect(box.x, box.y, box.w, box.h);
        }
        paintedCount = 0;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.strokeStyle = INK;
        g.fillStyle = '#ffffff';
        edges.left = bounds.left * scale;
        edges.top = bounds.top * scale;
        edges.right = bounds.right * scale;
        edges.bottom = bounds.bottom * scale;

        for (let i = 0; i < cells.length; i++) {
            const circle = circlePool[i] || (circlePool[i] = {});
            circle.x = cells[i].x * scale;
            circle.y = cells[i].y * scale;
            circle.r = cells[i].r * scale;
            circles[i] = circle;
        }
        circles.length = cells.length;
        placedCount = 0;
        // The player's own labels first, then the larger cells'. The own name
        // is shown at least once, on the largest own cell if nowhere else.
        let named = false;
        let largest = -1;
        for (let i = cells.length - 1; i >= 0; i--) {
            if (!cells[i].own || !onScreen(circles[i])) continue;
            if (largest < 0) largest = i;
            if (label(i, scale, showMass) && cells[i].name) named = true;
        }
        if (!named && largest >= 0 && cells[largest].name) label(largest, scale, showMass, true);
        for (let i = cells.length - 1; i >= 0; i--) {
            if (!cells[i].own) label(i, scale, showMass);
        }
    };

    const onScreen = ({ x, y, r }) => x + r >= 0 && y + r >= 0 && x - r <= width && y - r <= height;

    const findFaces = (scale) => {
        faces.length = 0;
        for (const cell of cells) {
            if (!cell.faceHalf) continue;
            faces.push({
                left: (cell.faceX - cell.faceHalf) * scale,
                right: (cell.faceX + cell.faceHalf) * scale,
                top: cell.faceTop * scale,
                bottom: cell.chin * scale
            });
        }
        view.left = Math.max(0, edges.left);
        view.top = Math.max(0, edges.top);
        view.right = Math.min(width, edges.right);
        view.bottom = Math.min(height, edges.bottom);
        return faces;
    };

    // Returns whether the label was shown. `forced`: show it whatever covers the cell.
    const label = (index, scale, showMass, forced) => {
        const cell = cells[index];
        if (!onScreen(circles[index])) return false;
        const { x, y, r: radius } = circles[index];
        const name = cell.name;
        const mass = showMass ? String(Math.round(cell.mass)) : '';
        if (!name && !mass) return false;
        target.x = x;
        target.y = y;
        target.r = radius;
        // The lowest the chin gets, so that a label does not jump as the cell turns.
        target.chin = cell.labelChin * scale;
        target.signedIn = cell.signedIn && Boolean(name);
        layoutLabel(layout, target, name, mass, edges, measure, width);
        const box = placed[placedCount] || (placed[placedCount] = {});
        if (forced) ownSpot(box, layout, circles[index], findFaces(scale), view, lastOwn);
        else if (!chooseSpot(box, layout, circles, index, placed, placedCount, edges)) return false;
        placedCount++;

        let line = layout.top;
        if (layout.name) {
            const size = layout.size;
            const middle = line + size / 2;
            const mark = target.signedIn ? badgeSpace(size) : 0;
            const centre = layout.x - mark / 2;
            write(layout.name, size, centre, middle);
            if (mark) badge(centre + measure(layout.name, size) / 2 + 5, middle, size * 0.75);
            line += size;
        }
        if (mass) write(mass, layout.massSize, layout.x, line + layout.massSize / 2);
        remember(Math.floor(box.left) - SPILL, Math.floor(box.top) - SPILL,
            Math.ceil(layout.width) + SPILL * 2, Math.ceil(layout.height) + SPILL * 2);
        return true;
    };

    return { fit, draw };
};

module.exports = createLabels;
