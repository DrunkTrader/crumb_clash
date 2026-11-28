// A cell's face. Besides drawing it, this records on the cell where the face
// ended up (faceX, faceTop, faceHalf, chin, labelChin; buffer pixels), so that
// the labels can keep clear of it.

const { INK } = require('./sprites');

const VARIANTS = 4; // smile, grin, determined, rosy
const LARGE = 30; // buffer radius from which a face gets finer detail

const box = (g, x, y, w, h, color) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
};

// A rectangle with its corner pixels cut away.
const rounded = (g, x, y, w, h, cut, color) => {
    g.fillStyle = color;
    g.fillRect(x + cut, y, w - cut * 2, h);
    g.fillRect(x, y + cut, w, h - cut * 2);
};

const smile = (g, x, y, w, line) => {
    const left = x - (w >> 1);
    box(g, left, y + line, w, line, INK);
    box(g, left - line, y, line, line, INK);
    box(g, left + w, y, line, line, INK);
    return line * 2;
};

// One for each variant. Each returns the height it used.
const MOUTHS = [
    smile,
    // Open grin with teeth and a tongue.
    (g, x, y, w, line) => {
        const height = line * 2 + Math.max(1, Math.round(w * 0.2));
        const wide = w + line * 2;
        rounded(g, x - (wide >> 1), y, wide, height, line, INK);
        box(g, x - (wide >> 1) + line, y, wide - line * 2, line, '#ffffff');
        box(g, x - (w >> 2), y + height - line * 2, w >> 1, line, '#ff7d8a');
        return height;
    },
    // Set mouth, up at one corner.
    (g, x, y, w, line) => {
        box(g, x - (w >> 1), y + line, w, line, INK);
        box(g, x - (w >> 1) + w, y, line, line, INK);
        return line * 2;
    },
    (g, x, y, w, line) => smile(g, x, y, Math.max(line * 2, w >> 1), line)
];

const drawFace = (g, cell, x, y, r, edges) => {
    // Small cells get plain white eyes; an outline would fuse them into a bar.
    const outlined = r >= 12;
    const large = r >= LARGE;
    const least = r >= 7 ? 4 : 3;
    const eyeWidth = Math.max(least, Math.round(r * (large ? 0.21 : 0.23)));
    const eyeHeight = Math.max(least, Math.round(r * (large ? 0.26 : 0.29)));
    const pupil = Math.max(2, Math.round(eyeWidth * 0.55));
    const inset = eyeWidth >= 6 ? 1 : 0;
    const border = large ? 2 : 1;
    // Outlined eyes keep two clear pixels between them, or they read as a mask.
    const gap = Math.max(outlined ? border + 1 : 1, Math.round(r * 0.1));
    // A cell flattened against a wall keeps its face on the inside.
    const half = gap + eyeWidth + border;
    const faceX = Math.max(edges.left + half,
        Math.min(edges.right - half, x + Math.round(cell.dx * r * 0.22)));
    const eyeY = Math.max(edges.top + border + 1, Math.min(edges.bottom - eyeHeight - 2,
        y - Math.round(r * 0.52) + Math.round(cell.dy * r * 0.1)));
    // The pupils sit towards the side of the eye that faces the way ahead.
    const lookX = inset + Math.round((eyeWidth - pupil - inset * 2) * (cell.dx + 1) / 2);
    const lookY = inset + Math.round((eyeHeight - pupil - inset * 2) * (cell.dy + 1) / 2);

    for (let side = 0; side < 2; side++) {
        const eyeX = side ? faceX + gap : faceX - gap - eyeWidth;
        if (outlined) {
            rounded(g, eyeX - border, eyeY - border, eyeWidth + border * 2, eyeHeight + border * 2,
                large ? 2 : 0, INK);
        }
        rounded(g, eyeX, eyeY, eyeWidth, eyeHeight, large ? 1 : 0, '#ffffff');
        box(g, eyeX + lookX, eyeY + lookY, pupil, pupil, INK);
        if (large) {
            const glint = Math.max(1, pupil >> 2);
            box(g, eyeX + lookX + glint, eyeY + lookY + glint, glint, glint, '#ffffff');
        }
    }
    cell.faceX = faceX;
    cell.faceTop = eyeY - border;
    cell.faceHalf = half;
    cell.chin = eyeY + eyeHeight + border;
    // How much lower the same face sits when the cell looks straight down.
    const drop = Math.round(r * 0.1) - Math.round(cell.dy * r * 0.1);
    cell.labelChin = cell.chin + drop;
    if (r < 12) return;

    const line = Math.max(1, Math.round(r * 0.05));
    const mouthY = eyeY + eyeHeight + border + Math.max(1, Math.round(r * 0.05));
    const variant = cell.face % VARIANTS;
    if (variant === 2) {
        // Brows that slant down towards the middle.
        const brow = eyeWidth >> 1;
        const top = eyeY - border - line;
        box(g, faceX - gap - eyeWidth - border, top - line, brow + border, line, INK);
        box(g, faceX - gap - eyeWidth + brow, top, eyeWidth - brow + border, line, INK);
        box(g, faceX + gap + eyeWidth - brow, top - line, brow + border, line, INK);
        box(g, faceX + gap - border, top, eyeWidth - brow + border, line, INK);
        cell.faceTop = top - line;
    } else if (variant === 3) {
        const cheek = Math.max(2, Math.round(r * 0.13));
        box(g, faceX - half, mouthY, cheek, line + 1, '#ff8f9c');
        box(g, faceX + half - cheek, mouthY, cheek, line + 1, '#ff8f9c');
    }
    cell.chin = mouthY + MOUTHS[variant](g, faceX, mouthY, Math.round(r * 0.28), line);
    cell.labelChin = cell.chin + drop;
};

module.exports = {
    VARIANTS,
    drawFace
};
