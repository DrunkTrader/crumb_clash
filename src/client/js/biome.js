// Which ground an arena has. It follows from the arena id alone, so the same
// link always looks the same and the server is not involved.

const BIOMES = ['grass', 'sand', 'snow', 'night'];

// FNV-1a, 32 bit.
const hashId = (id) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
};

// `arenaId` is what the page address asked for; null means the public arena.
const biomeFor = (arenaId) => BIOMES[hashId(arenaId === null ? 'public' : arenaId) % BIOMES.length];

module.exports = {
    BIOMES,
    hashId,
    biomeFor
};
