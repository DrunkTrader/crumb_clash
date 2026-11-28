// The game world. It is painted into a buffer a third of the screen size and
// scaled up unsmoothed. Names and mass go on a separate full-resolution canvas.
// Neither global.screen nor the input canvas's size is touched here.

const sprites = require('./sprites');
const { fillCircle, fillLit } = require('./pixel');
const createLabels = require('./labels');
const ground = require('./ground');
const { drawFace } = require('./face');
const { BIOMES, hashId } = require('./biome');

const SCALE = 3; // screen pixels per buffer pixel
const { INK, INKS } = sprites;

const byMass = (a, b) => a.mass - b.mass;

// Half the length of a line cutting a circle this far from its centre.
const chord = (radius, distance) =>
    distance < radius ? Math.round(Math.sqrt(radius * radius - distance * distance)) : 0;

const createRenderer = (view, labelCanvas) => {
    const buffer = document.createElement('canvas');
    const g = buffer.getContext('2d');
    const out = view.getContext('2d');
    const labels = createLabels(labelCanvas);
    const patterns = {};
    // Cell records are kept and reused from frame to frame.
    const pool = [];
    const cells = [];
    // Buffer position of the world's origin, and the buffer size.
    let originX = 0;
    let originY = 0;
    let width = 0;
    let height = 0;
    // The arena's edges in the buffer.
    const edges = { left: 0, top: 0, right: 0, bottom: 0 };

    const toX = (x) => Math.round(x / SCALE) + originX;
    const toY = (y) => Math.round(y / SCALE) + originY;

    const fit = (screen) => {
        const w = Math.ceil(screen.width / SCALE);
        const h = Math.ceil(screen.height / SCALE);
        if (w !== width || h !== height) {
            width = buffer.width = w;
            height = buffer.height = h;
        }
    };

    const tiled = (pattern, size) => {
        const shiftX = ((originX % size) + size) % size;
        const shiftY = ((originY % size) + size) % size;
        g.fillStyle = pattern;
        g.translate(shiftX - size, shiftY - size);
        g.fillRect(0, 0, width + size, height + size);
        g.translate(size - shiftX, size - shiftY);
    };

    const drawGround = (biome) => {
        if (!patterns[biome]) {
            patterns[biome] = {
                base: g.createPattern(ground.baseTile(biome), 'repeat'),
                props: g.createPattern(ground.propTile(biome), 'repeat')
            };
        }
        tiled(patterns[biome].base, ground.BASE_TILE);
        tiled(patterns[biome].props, ground.PROP_TILE);
    };

    // The arena's edge is always marked, just outside the playing area.
    const drawEdge = (biome) => {
        const { left, top, right, bottom } = edges;
        g.fillStyle = ground.GROUNDS[biome].edge;
        g.fillRect(left - 2, top - 2, right - left + 4, 2);
        g.fillRect(left - 2, bottom, right - left + 4, 2);
        g.fillRect(left - 2, top, 2, bottom - top);
        g.fillRect(right, top, 2, bottom - top);
    };

    // Beyond the arena the ground is dimmed.
    const drawOutside = (left, top, right, bottom) => {
        g.fillStyle = 'rgba(8, 16, 20, 0.42)';
        if (left > 0) g.fillRect(0, 0, left, height);
        if (right < width) g.fillRect(right, 0, width - right, height);
        const from = Math.max(0, left);
        const to = Math.min(width, right);
        if (top > 0) g.fillRect(from, 0, to - from, top);
        if (bottom < height) g.fillRect(from, bottom, to - from, height - bottom);
    };

    // A fence post: pointed top, wood with a lit side.
    const POST_GAP = 18;
    const post = (x, y) => {
        g.fillStyle = INK;
        g.fillRect(x - 1, y - 9, 2, 1);
        g.fillRect(x - 2, y - 8, 4, 1);
        g.fillRect(x - 3, y - 7, 6, 12);
        g.fillStyle = '#c9773f';
        g.fillRect(x - 1, y - 8, 2, 1);
        g.fillRect(x - 2, y - 7, 4, 11);
        g.fillStyle = '#f0ad72';
        g.fillRect(x - 2, y - 7, 1, 11);
    };

    const rail = (x, y, w, h) => {
        g.fillStyle = INK;
        g.fillRect(x, y, w, h);
        g.fillStyle = '#c9773f';
        if (w > h) g.fillRect(x, y + 1, w, h - 2);
        else g.fillRect(x + 1, y, w - 2, h);
    };

    // Where the first post in view stands, for a side beginning at `start`.
    const firstPost = (start) => start < -9 ? start + Math.ceil((-9 - start) / POST_GAP) * POST_GAP : start;

    // The optional border: rails and posts. Only what is in view is drawn.
    const drawFence = (left, top, right, bottom) => {
        const west = Math.max(0, left);
        const east = Math.min(width, right);
        const north = Math.max(0, top);
        const south = Math.min(height, bottom);
        for (let side = 0; side < 2; side++) {
            const y = side ? bottom : top;
            if (east > west) {
                rail(west, y - 5, east - west, 4);
                rail(west, y, east - west, 4);
            }
            const x = side ? right : left;
            if (south > north) rail(x - 2, north, 4, south - north);
        }
        for (let x = firstPost(left); x <= Math.min(right, width + 9); x += POST_GAP) {
            post(x, top);
            post(x, bottom);
        }
        for (let y = firstPost(top); y <= Math.min(bottom, height + 9); y += POST_GAP) {
            post(left, y);
            post(right, y);
        }
    };

    const outOfView = (x, y, r) => x + r < 0 || y + r < 0 || x - r > width || y - r > height;

    const drawSprite = (sprite, entity) => {
        const x = toX(entity.x) - (sprite.width >> 1);
        const y = toY(entity.y) - (sprite.height >> 1);
        if (x < width && y < height && x + sprite.width > 0 && y + sprite.height > 0) {
            g.drawImage(sprite, x, y);
        }
    };

    const bufferRadius = (radius) => Math.max(2, Math.round(radius / SCALE));

    // The outline along the flat side of a cell that is pressed against a wall.
    const drawFlatSides = (x, y, r, thickness) => {
        g.fillStyle = INK;
        let half = chord(r, x - edges.left);
        if (half) g.fillRect(edges.left, y - half, thickness, half * 2);
        half = chord(r, edges.right - x);
        if (half) g.fillRect(edges.right - thickness, y - half, thickness, half * 2);
        half = chord(r, y - edges.top);
        if (half) g.fillRect(x - half, edges.top, half * 2, thickness);
        half = chord(r, edges.bottom - y);
        if (half) g.fillRect(x - half, edges.bottom - thickness, half * 2, thickness);
    };

    const drawCell = (cell) => {
        const { x, y, r } = cell;
        // Until a face is drawn there is nothing for a label to keep clear of.
        cell.chin = y;
        cell.labelChin = y;
        cell.faceX = x;
        cell.faceTop = y;
        cell.faceHalf = 0;
        if (outOfView(x, y, r)) return;
        const ink = INKS[cell.ink];
        const edge = r < 14 ? 1 : 2;
        const inner = r - edge;
        g.fillStyle = INK;
        fillCircle(g, x, y, r, height);
        g.fillStyle = ink.shade;
        fillCircle(g, x, y, inner, height);
        g.fillStyle = ink.base;
        fillLit(g, x, y, inner, Math.max(1, Math.round(r * 0.14)), height);
        const shine = Math.max(1, Math.round(r * 0.1));
        g.fillStyle = ink.light;
        g.fillRect(x - Math.round(r * 0.62), y - Math.round(r * 0.42), shine, shine * 2);
        g.fillRect(x - Math.round(r * 0.62) + shine, y - Math.round(r * 0.42) - shine, shine, shine);
        drawFlatSides(x, y, r, edge);
        if (r >= 5) drawFace(g, cell, x, y, r, edges);
    };

    const collectCells = (users, facing, ownId) => {
        let count = 0;
        for (let i = 0; i < users.length; i++) {
            const user = users[i];
            const heading = facing.of(user.id);
            const ink = sprites.inkIndex(user.hue);
            // Which face a player wears follows from their id.
            const face = hashId(String(user.id));
            for (let j = 0; j < user.cells.length; j++) {
                const source = user.cells[j];
                const cell = pool[count] || (pool[count] = {});
                cell.x = toX(source.x);
                cell.y = toY(source.y);
                cell.r = bufferRadius(source.radius);
                cell.mass = source.mass;
                cell.ink = ink;
                cell.face = face;
                cell.own = user.id === ownId;
                cell.faceHalf = 0; // set again when a face is drawn
                cell.name = user.name || '';
                cell.signedIn = Boolean(user.signedIn);
                cell.dx = heading ? heading.dx : 0;
                cell.dy = heading ? heading.dy : 0;
                cells[count] = cell;
                count++;
            }
        }
        cells.length = count;
        cells.sort(byMass);
    };

    // `scene`: player (view centre), screen, game, users, foods, viruses,
    // fireFood, facing, biome, border and showMass.
    const draw = (scene) => {
        const { player, screen, game } = scene;
        fit(screen);
        labels.fit(screen);
        originX = Math.round(screen.width / 2 / SCALE) - Math.round(player.x / SCALE);
        originY = Math.round(screen.height / 2 / SCALE) - Math.round(player.y / SCALE);

        const left = edges.left = toX(0);
        const top = edges.top = toY(0);
        const right = edges.right = toX(game.width);
        const bottom = edges.bottom = toY(game.height);

        drawGround(scene.biome);
        drawOutside(left, top, right, bottom);
        drawEdge(scene.biome);

        const { foods, fireFood, viruses } = scene;
        for (let i = 0; i < foods.length; i++) {
            drawSprite(sprites.food(bufferRadius(foods[i].radius), sprites.inkIndex(foods[i].hue)), foods[i]);
        }
        for (let i = 0; i < fireFood.length; i++) {
            drawSprite(sprites.mass(bufferRadius(fireFood[i].radius), sprites.inkIndex(fireFood[i].hue)), fireFood[i]);
        }
        const biomeIndex = BIOMES.indexOf(scene.biome);
        for (let i = 0; i < viruses.length; i++) {
            drawSprite(sprites.burr(bufferRadius(viruses[i].radius), biomeIndex), viruses[i]);
        }
        if (scene.border) drawFence(left, top, right, bottom);

        // Cells are flattened against the arena's edge.
        collectCells(scene.users, scene.facing, player.id);
        g.save();
        g.beginPath();
        g.rect(left, top, right - left, bottom - top);
        g.clip();
        for (let i = 0; i < cells.length; i++) drawCell(cells[i]);
        g.restore();

        // Resizing a canvas turns smoothing back on, so it is set every time.
        out.imageSmoothingEnabled = false;
        out.drawImage(buffer, 0, 0, width * SCALE, height * SCALE);
        labels.draw(cells, SCALE, scene.showMass, edges);
    };

    return { draw };
};

module.exports = {
    SCALE,
    createRenderer
};
