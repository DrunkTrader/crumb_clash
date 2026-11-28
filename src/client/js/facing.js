// Where each player is heading, worked out from how their centre moved between
// updates. Entries are changed in place; nothing is allocated per update for a
// player already known.

const MOVED = 0.4; // world units; less than this counts as standing still
const SMOOTHING = 0.35;
const PRUNE_EVERY = 200;

const createFacing = () => {
    const seen = new Map();
    let tick = 0;

    const update = (users) => {
        tick++;
        for (let i = 0; i < users.length; i++) {
            const { id, x, y } = users[i];
            const entry = seen.get(id);
            if (!entry) {
                seen.set(id, { x, y, dx: 0, dy: 0, tick });
                continue;
            }
            const stepX = x - entry.x;
            const stepY = y - entry.y;
            const length = Math.sqrt(stepX * stepX + stepY * stepY);
            // A long jump (respawn, split) says nothing about the heading.
            if (length > MOVED && length < 100) {
                entry.dx += (stepX / length - entry.dx) * SMOOTHING;
                entry.dy += (stepY / length - entry.dy) * SMOOTHING;
            }
            entry.x = x;
            entry.y = y;
            entry.tick = tick;
        }
        if (tick % PRUNE_EVERY === 0) {
            seen.forEach((entry, id) => {
                if (tick - entry.tick > PRUNE_EVERY) seen.delete(id);
            });
        }
    };

    return {
        update,
        of: (id) => seen.get(id),
        clear: () => seen.clear()
    };
};

module.exports = {
    createFacing
};
