// Where a cell's name and mass go, in screen pixels. Inside the cell they sit
// below the face and within the round outline; when that cannot be done they go
// outside the cell. Kept free of the canvas so that it can be tested.

const SMALLEST_INSIDE = 11;
const PAD = 3;
const CUT_INSIDE_FROM = 70; // a cell this large keeps its lettering up and cuts instead
const SHORTEN_FROM = 48; // smaller than this, a cut name would be a stump
const DOTS = '…';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const massSizeFor = (size) => Math.max(10, Math.round(size * 0.72));
// Room taken by the signed-in tile beside a name.
const badgeSpace = (size) => Math.round(size * 0.75) + 8;

// The longest start of `text` that fits in `room` with an ellipsis.
const shorten = (text, size, room, measure) => {
    if (measure(text, size) <= room) return text;
    let low = 0;
    let high = text.length;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (measure(text.slice(0, middle) + DOTS, size) <= room) low = middle;
        else high = middle - 1;
    }
    return text.slice(0, low) + DOTS;
};

const nameWidth = (cell, name, size, measure) =>
    name ? measure(name, size) + (cell.signedIn ? badgeSpace(size) : 0) : 0;

// Tries the inside of the cell at one font size, narrowing the range of allowed
// centre positions row by row.
const inside = (out, cell, name, mass, size, edges, measure) => {
    const inner = cell.r - (cell.r >= 42 ? 7 : 4); // within the outline
    const massSize = mass ? massSizeFor(size) : 0;
    const top = cell.chin + PAD;
    let bottom = top;
    let low = -Infinity;
    let high = Infinity;
    let widest = 0;
    const row = (width, height) => {
        bottom += height;
        if (bottom > cell.y + inner || bottom > edges.bottom) return false;
        // The glyphs stop a little short of the row's lower edge.
        const d = bottom - height * 0.15 - cell.y;
        const half = Math.sqrt(Math.max(0, inner * inner - d * d));
        low = Math.max(low, Math.max(cell.x - half, edges.left + 2) + width / 2);
        high = Math.min(high, Math.min(cell.x + half, edges.right - 2) - width / 2);
        widest = Math.max(widest, width);
        return low <= high;
    };
    if (name && !row(nameWidth(cell, name, size, measure), size)) return false;
    if (mass && !row(measure(mass, massSize), massSize)) return false;
    out.inside = true;
    out.name = name;
    out.size = size;
    out.massSize = massSize;
    out.x = clamp(cell.x, low, high);
    out.top = top;
    out.width = widest;
    out.height = bottom - top;
    return true;
};

// `cell`: x, y, r, chin and signedIn. `edges`: the arena. `name` and `mass` are
// strings, either may be empty. Fills and returns `out`.
const layoutLabel = (out, cell, name, mass, edges, measure, viewWidth) => {
    const preferred = Math.round(clamp(cell.r / 3.8, 12, 30));
    // A large cell shortens a long name rather than shrinking it to fit.
    const large = cell.r >= CUT_INSIDE_FROM;
    const smallest = large ? Math.max(SMALLEST_INSIDE, Math.round(preferred * 0.65)) : SMALLEST_INSIDE;
    for (let size = preferred; size >= smallest; size--) {
        if (name && nameWidth(cell, name, size, measure) > viewWidth * 0.6) continue;
        if (inside(out, cell, name, mass, size, edges, measure)) return out;
    }
    if (name && cell.r >= SHORTEN_FROM) {
        for (let size = clamp(preferred, 12, 20); size >= SMALLEST_INSIDE; size--) {
            // The rows under a face narrow quickly, so a tighter cut is tried too.
            for (const part of [1.35, 1]) {
                const room = Math.min(cell.r * part, viewWidth * 0.6) - (cell.signedIn ? badgeSpace(size) : 0);
                if (inside(out, cell, shorten(name, size, room, measure), mass, size, edges, measure)) return out;
            }
        }
    }
    const size = clamp(preferred, 12, 18);
    const massSize = mass ? massSizeFor(size) : 0;
    const room = Math.min(viewWidth - 16, Math.max(104, cell.r * 2.4)) -
        (cell.signedIn ? badgeSpace(size) : 0);
    out.inside = false;
    out.name = name ? shorten(name, size, room, measure) : '';
    out.size = size;
    out.massSize = massSize;
    out.height = (name ? size : 0) + massSize;
    out.width = Math.max(nameWidth(cell, out.name, size, measure), mass ? measure(mass, massSize) : 0);
    out.x = clamp(cell.x, edges.left + out.width / 2 + 2, edges.right - out.width / 2 - 2);
    out.top = cell.y + cell.r + PAD;
    if (out.top + out.height > edges.bottom) out.top = cell.y - cell.r - PAD - out.height;
    return out;
};

const GRACE = 2; // a label may graze by this much

// `box`: left, top, right, bottom. `circle`: x, y, r.
const meets = (box, circle) => {
    const dx = circle.x - clamp(circle.x, box.left + GRACE, box.right - GRACE);
    const dy = circle.y - clamp(circle.y, box.top + GRACE, box.bottom - GRACE);
    return dx * dx + dy * dy < circle.r * circle.r;
};

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// Whether the label laid out for `circles[index]` may be shown, and where.
// `circles` are in drawing order, so later ones lie on top. `placed` holds the
// first `count` boxes already taken by more important labels. Fills `box`.
// A label outside its cell must be clear of every other cell, or it would seem
// to name that one; it goes below, else above, else nowhere.
const chooseSpot = (box, layout, circles, index, placed, count, edges) => {
    const own = circles[index];
    for (let j = index + 1; j < circles.length; j++) {
        const dx = circles[j].x - own.x;
        const dy = circles[j].y - own.y;
        if (dx * dx + dy * dy < circles[j].r * circles[j].r) return false;
    }
    box.left = layout.x - layout.width / 2;
    box.right = box.left + layout.width;
    const spots = layout.inside ? 1 : 2;
    for (let spot = 0; spot < spots; spot++) {
        box.top = spot ? own.y - own.r - PAD - layout.height : layout.top;
        box.bottom = box.top + layout.height;
        if (!layout.inside && (box.top < edges.top || box.bottom > edges.bottom)) continue;
        let free = true;
        for (let j = layout.inside ? index + 1 : 0; free && j < circles.length; j++) {
            if (j !== index && meets(box, circles[j])) free = false;
        }
        for (let k = 0; free && k < count; k++) {
            if (overlaps(box, placed[k])) free = false;
        }
        if (free) {
            layout.top = box.top;
            return true;
        }
    }
    return false;
};

const RINGS = 40;
const STEP = 12;
const CLEAR = 2; // room kept between a label and a face

// How much of `box` lies over any of the faces.
const overFaces = (box, faces) => {
    let sum = 0;
    for (let i = 0; i < faces.length; i++) {
        const face = faces[i];
        const w = Math.min(box.right + CLEAR, face.right) - Math.max(box.left - CLEAR, face.left);
        const h = Math.min(box.bottom + CLEAR, face.bottom) - Math.max(box.top - CLEAR, face.top);
        if (w > 0 && h > 0) sum += w * h;
    }
    return sum;
};

// The player's own name is always shown. When `chooseSpot` finds no place for
// it, it goes over whatever is there except a face: where it would sit anyway,
// else below, above or beside the cell, further out until there is room.
// `view` is the part of the screen a label may use. `last`, kept between frames,
// holds where it went, so that it stays there while that is near and clear.
// Fills `box`.
const ownSpot = (box, layout, own, faces, view, last = {}) => {
    let least = Infinity;
    let bestLeft = 0;
    let bestTop = 0;
    const attempt = (x, top) => {
        box.left = clamp(x - layout.width / 2, view.left + 2, view.right - layout.width - 2);
        box.right = box.left + layout.width;
        box.top = clamp(top, view.top, view.bottom - layout.height);
        box.bottom = box.top + layout.height;
        const covered = overFaces(box, faces);
        if (covered < least) {
            least = covered;
            bestLeft = box.left;
            bestTop = box.top;
        }
        return covered === 0;
    };
    const level = own.y - layout.height / 2;
    const beside = own.r + PAD + layout.width / 2;
    const near = Math.abs(last.dx) <= own.r + layout.width && Math.abs(last.dy) <= own.r + 4 * STEP;
    let found = near && attempt(own.x + last.dx, own.y + last.dy);
    found = found || (layout.inside && attempt(layout.x, layout.top));
    for (let ring = 0; !found && ring < RINGS; ring++) {
        const far = ring * STEP;
        found = attempt(own.x, own.y + own.r + PAD + far) ||
            attempt(own.x, own.y - own.r - PAD - layout.height - far) ||
            attempt(own.x + beside + far, level) ||
            attempt(own.x - beside - far, level);
    }
    box.left = bestLeft;
    box.right = bestLeft + layout.width;
    box.top = bestTop;
    box.bottom = bestTop + layout.height;
    layout.x = bestLeft + layout.width / 2;
    layout.top = bestTop;
    last.dx = layout.x - own.x;
    last.dy = bestTop - own.y;
};

module.exports = {
    ownSpot,
    chooseSpot,
    badgeSpace,
    layoutLabel,
    shorten
};
