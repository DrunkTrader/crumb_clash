'use strict';

// Knows every arena, loads one when somebody connects to it and enforces the
// limits that span arenas.

const {randomBytes} = require('crypto');
const {Arena} = require('./arena');

const PUBLIC_ID = 'public';
const PRIVATE_ID = /^[A-Za-z0-9_-]{8,32}$/;
const ARENA_NAME = /^[\w ]{1,30}$/;
const NAME_RULE = 'Arena names are 1 to 30 letters, numbers, spaces or underscores.';

// The trimmed name, or null if it is not allowed.
const parseArenaName = (name) => {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    return ARENA_NAME.test(trimmed) ? trimmed : null;
};

// 72 random bits: the link is the only way in.
const newArenaId = () => randomBytes(9).toString('base64url');

// True for a value that could name an arena, whether or not it exists.
const isArenaId = (id) => typeof id === 'string' && (id === PUBLIC_ID || PRIVATE_ID.test(id));

class ArenaManager {
    constructor({config, guard, store}) {
        this.config = config;
        this.guard = guard;
        this.store = store;
        this.live = new Map(); // id -> Arena
        this.live.set(PUBLIC_ID, new Arena(PUBLIC_ID, this));
    }

    // {id, name} of a known arena, or null.
    describe(id) {
        if (!isArenaId(id)) return null;
        if (id === PUBLIC_ID) return {id, name: 'Public arena'};
        const saved = this.store.getArena(id);
        return saved && {id, name: saved.name};
    }

    get(id) {
        if (!this.describe(id)) return null;
        let arena = this.live.get(id);
        if (!arena) {
            arena = new Arena(id, this);
            this.live.set(id, arena);
        }
        return arena;
    }

    // The one way to make a private arena. Returns {id, name}, or {error}.
    // With `expires` it is removed once nobody has played in it for a while.
    createPrivate(name = 'Private arena', {expires = false} = {}) {
        const trimmed = parseArenaName(name);
        if (!trimmed) return {error: NAME_RULE};
        this.store.pruneUnused(this.config.limits.unusedArenaTtlMs, (id) => this.live.has(id));
        if (this.store.arenaCount >= this.config.limits.maxPrivateArenas) {
            return {error: 'No more arenas can be created.'};
        }
        const id = newArenaId();
        const record = {id, name: trimmed, createdAt: this.store.now().toISOString()};
        if (expires) record.expires = true;
        if (!this.store.addArena(record)) {
            return {error: 'Could not save the arena, try again later.', unsaved: true};
        }
        return {id, name: trimmed};
    }

    // Room for one more arena on top of `pending` ones being paid for?
    hasRoom(pending = 0) {
        return this.store.arenaCount + pending < this.config.limits.maxPrivateArenas;
    }

    // A paid arena. It never expires, and the cap was checked before the payment
    // was approved. `payment` is {id, uid, txid, amount}.
    createPaid(name, payment) {
        const id = newArenaId();
        const createdAt = this.store.now().toISOString();
        const saved = this.store.addPaidArena({id, name, createdAt},
            {...payment, arenaId: id, completed: false, createdAt});
        if (!saved) return {error: 'Could not save the arena, try again later. You will not pay twice.'};
        return {id, name};
    }

    // Keeps arenas with players in them from looking unused after a restart.
    touchOpen() {
        for (const arena of this.live.values()) {
            if (arena.id !== PUBLIC_ID && arena.humanCount() > 0) this.store.markUsed(arena.id);
        }
    }

    totalHumans() {
        let total = 0;
        for (const arena of this.live.values()) total += arena.humanCount();
        return total;
    }

    // Why this address may not add a player to this arena, or null.
    addressRefusal(arena, address) {
        const limits = this.config.limits;
        if (!address) return null;
        let players = 0;
        let alreadyHere = false;
        const privateArenas = new Set();
        for (const other of this.live.values()) {
            const count = other.humansFrom(address);
            if (count === 0) continue;
            players += count;
            if (other === arena) alreadyHere = true;
            if (other.id !== PUBLIC_ID) privateArenas.add(other.id);
        }
        if (players >= limits.maxPlayersPerAddress) return 'Too many players from your network, try again later.';
        if (arena.id !== PUBLIC_ID && !alreadyHere && privateArenas.size >= limits.maxArenasPerAddress) {
            return 'Your network is already playing in too many arenas.';
        }
        return null;
    }

    // Why a player may not join this arena now, or null.
    joinRefusal(arena, address) {
        const limits = this.config.limits;
        const byAddress = this.addressRefusal(arena, address);
        if (byAddress) return byAddress;
        if (arena.humanCount() >= limits.maxPlayersPerArena) return 'Game is full, try again later.';
        if (this.totalHumans() >= limits.maxPlayers) return 'All arenas are full, try again later.';
        if (!arena.running && arena.id !== PUBLIC_ID) {
            // One of the running places is always kept for the public arena.
            const busy = [...this.live.values()].filter((other) => other.running && other.id !== PUBLIC_ID);
            if (busy.length >= limits.maxActiveArenas - 1) return 'Too many arenas are busy, try again later.';
        }
        return null;
    }

    // Called when an arena has no connections left. The public one stays.
    released(arena) {
        arena.stop();
        // The expiry clock of a dev arena starts again when the last one leaves.
        if (arena.id !== PUBLIC_ID) this.store.markUsed(arena.id);
        if (arena.id !== PUBLIC_ID && this.live.get(arena.id) === arena) {
            this.live.delete(arena.id);
        }
    }
}

module.exports = {
    ArenaManager,
    isArenaId,
    parseArenaName,
    PUBLIC_ID
};
