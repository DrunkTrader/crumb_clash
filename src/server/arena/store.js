'use strict';

// Private arenas and weekly best scores, kept in memory and saved to one JSON file.
// Every lookup uses a Map, so names such as '__proto__' are ordinary keys.

const fs = require('fs');
const path = require('path');
const {isoWeek} = require('./week');

class Store {
    constructor(file, limits, now = () => new Date()) {
        this.file = file;
        this.limits = limits; // {keepPerWeek, weeksKept}
        this.now = now;
        this.arenas = new Map(); // id -> {id, name, createdAt}
        this.scores = new Map(); // arena id -> week -> player key -> {name, mass}
        // Pi payment id -> {id, uid, txid, amount, arenaId, completed, createdAt}. Never removed.
        this.payments = new Map();
        this.dirty = false;
        this.saveFailed = false;
        this.load();
    }

    load() {
        let text;
        try {
            text = fs.readFileSync(this.file, 'utf8');
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
            return;
        }
        try {
            const data = JSON.parse(text);
            for (const arena of data.arenas) {
                this.arenas.set(arena.id, arena);
            }
            for (const payment of data.payments || []) {
                this.payments.set(payment.id, payment);
            }
            for (const {arena, week, key, name, mass} of data.scores) {
                this.weekScores(arena, week).set(key, {name, mass});
            }
        } catch (err) {
            // Kept aside for inspection rather than overwritten.
            const aside = this.file + '.corrupt-' + Date.now();
            fs.renameSync(this.file, aside);
            this.arenas.clear();
            this.scores.clear();
            this.payments.clear();
            console.error('[ERROR] Data file was unreadable and has been moved to ' + aside);
        }
    }

    // The scores of one arena and week, created if missing. Old weeks are dropped.
    weekScores(arenaId, week) {
        let weeks = this.scores.get(arenaId);
        if (!weeks) {
            weeks = new Map();
            this.scores.set(arenaId, weeks);
        }
        let entries = weeks.get(week);
        if (!entries) {
            entries = new Map();
            weeks.set(week, entries);
            [...weeks.keys()].sort().slice(0, -this.limits.weeksKept).forEach((old) => weeks.delete(old));
        }
        return entries;
    }

    // False, and the arena is not kept, if it could not be saved.
    addArena(arena) {
        this.arenas.set(arena.id, arena);
        this.dirty = true;
        if (this.flush()) return true;
        this.arenas.delete(arena.id);
        return false;
    }

    // The arena and the payment that bought it are saved together or not at all.
    addPaidArena(arena, payment) {
        this.payments.set(payment.id, payment);
        if (this.addArena(arena)) return true;
        this.payments.delete(payment.id);
        return false;
    }

    getPayment(id) {
        return this.payments.get(id) || null;
    }

    completePayment(id) {
        this.payments.get(id).completed = true;
        this.dirty = true;
        this.flush();
    }

    // Paid for and saved, but Pi's confirmation has not been seen.
    unfinishedPayments(uid) {
        return [...this.payments.values()].filter((payment) => payment.uid === uid && !payment.completed);
    }

    ownedArenas(uid) {
        return [...this.payments.values()]
            .filter((payment) => payment.uid === uid && payment.completed)
            .map((payment) => this.getArena(payment.arenaId))
            .filter(Boolean);
    }

    // Restarts the expiry clock of an expiring arena.
    markUsed(id) {
        const arena = this.arenas.get(id);
        if (!arena || !arena.expires) return;
        arena.usedAt = this.now().toISOString();
        this.dirty = true;
    }

    // Removes expiring arenas not played in for ttlMs, except those `inUse` says are open.
    pruneUnused(ttlMs, inUse) {
        const cutoff = this.now().getTime() - ttlMs;
        for (const {id, expires, createdAt, usedAt} of this.arenas.values()) {
            if (!expires || inUse(id) || !(Date.parse(usedAt || createdAt) <= cutoff)) continue;
            this.arenas.delete(id);
            this.scores.delete(id);
            this.dirty = true;
        }
    }

    getArena(id) {
        return this.arenas.get(id) || null;
    }

    get arenaCount() {
        return this.arenas.size;
    }

    currentWeek() {
        return isoWeek(this.now());
    }

    // Keeps the best mass per player for the week. Signed-in players are told
    // apart by `playerKey` ('pi:<uid>'), guests by name; empty names are not ranked.
    record(arenaId, name, mass, week = this.currentWeek(), playerKey = undefined) {
        if (!name || !Number.isFinite(mass)) return;
        const entries = this.weekScores(arenaId, week);
        // Guest names cannot contain ':', so they can never take a signed-in key.
        const key = playerKey || name.toLowerCase();
        const rounded = Math.round(mass);
        const previous = entries.get(key);
        if (previous) {
            if (rounded <= previous.mass) return;
        } else if (entries.size >= this.limits.keepPerWeek) {
            // Full: only a better score gets in, in place of the lowest.
            let lowestKey;
            let lowest = Infinity;
            for (const [otherKey, other] of entries) {
                if (other.mass < lowest) {
                    lowest = other.mass;
                    lowestKey = otherKey;
                }
            }
            if (rounded <= lowest) return;
            entries.delete(lowestKey);
        }
        entries.set(key, {name, mass: rounded});
        this.dirty = true;
    }

    top(arenaId, count, week = this.currentWeek()) {
        const weeks = this.scores.get(arenaId);
        const entries = weeks && weeks.get(week);
        if (!entries) return [];
        return [...entries]
            .sort(([, a], [, b]) => b.mass - a.mass)
            .slice(0, count)
            .map(([key, {name, mass}], i) => key.startsWith('pi:') ?
                {rank: i + 1, name, mass, signedIn: true} : {rank: i + 1, name, mass});
    }

    serialize() {
        const scores = [];
        for (const [arena, weeks] of this.scores) {
            for (const [week, entries] of weeks) {
                for (const [key, {name, mass}] of entries) {
                    scores.push({arena, week, key, name, mass});
                }
            }
        }
        return JSON.stringify({version: 1, arenas: [...this.arenas.values()],
            payments: [...this.payments.values()], scores});
    }

    // Writes a temporary file and renames it over the old one, so a crash
    // never leaves half a file. False if there is something it could not save.
    flush() {
        if (!this.dirty) return true;
        try {
            fs.mkdirSync(path.dirname(this.file), {recursive: true});
            fs.writeFileSync(this.file + '.tmp', this.serialize());
            fs.renameSync(this.file + '.tmp', this.file);
            this.dirty = false;
            this.saveFailed = false;
            return true;
        } catch (err) {
            // Stays dirty and is tried again; reported once per run of failures.
            if (!this.saveFailed) console.error('[ERROR] Could not save the data file', err);
            this.saveFailed = true;
            return false;
        }
    }
}

module.exports = {
    Store
};
