const expect = require('chai').expect;
const fs = require('fs');
const os = require('os');
const path = require('path');
const {isoWeek} = require('../src/server/arena/week');
const {Store} = require('../src/server/arena/store');

const limits = {keepPerWeek: 3, weeksKept: 2};
const tempDirs = [];
const tempFile = () => {
    tempDirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'arena-store-')));
    return path.join(tempDirs[tempDirs.length - 1], 'store.json');
};

describe('week.js', () => {
    for (const [date, week] of [
        ['2019-12-30T00:00:00Z', '2020-W01'],
        ['2020-12-31T12:00:00Z', '2020-W53'],
        ['2021-01-03T23:59:59Z', '2020-W53'],
        ['2021-01-04T00:00:00Z', '2021-W01'],
        ['2026-11-29T23:59:59Z', '2026-W48'],
        ['2026-11-30T00:00:00Z', '2026-W49']
    ]) {
        it(`should put ${date} in ${week}`, () => {
            expect(isoWeek(new Date(date))).to.equal(week);
        });
    }
});

describe('store.js', () => {
    after(() => tempDirs.forEach((dir) => fs.rmSync(dir, {recursive: true, force: true})));

    it('should keep the best mass per player and ignore empty names', () => {
        const store = new Store(tempFile(), limits);
        store.record('public', 'Ana', 40);
        store.record('public', 'ana', 25);
        store.record('public', 'Ana', 61.6);
        store.record('public', '', 999);
        expect(store.top('public', 10)).to.eql([{rank: 1, name: 'Ana', mass: 62}]);
    });

    it('should keep arenas apart', () => {
        const store = new Store(tempFile(), limits);
        store.record('public', 'Ana', 40);
        expect(store.top('otherarena00', 10)).to.eql([]);
    });

    it('should start a new board when the week rolls over', () => {
        let now = new Date('2026-11-29T23:59:59Z');
        const store = new Store(tempFile(), limits, () => now);
        store.record('public', 'Ana', 90);
        now = new Date('2026-11-30T00:00:00Z');
        expect(store.top('public', 10)).to.eql([]);
        store.record('public', 'Ana', 15);
        expect(store.top('public', 10)).to.eql([{rank: 1, name: 'Ana', mass: 15}]);
        expect(store.top('public', 10, '2026-W48')[0].mass).to.equal(90);
        now = new Date('2026-12-07T00:00:00Z');
        store.record('public', 'Ana', 11);
        expect(store.top('public', 10, '2026-W48')).to.eql([]);
    });

    it('should survive a restart', () => {
        const file = tempFile();
        const first = new Store(file, limits);
        first.addArena({id: 'abcdefgh1234', name: 'Club', createdAt: 'x'});
        first.record('abcdefgh1234', '__proto__', 33);
        first.flush();
        const second = new Store(file, limits);
        expect(second.getArena('abcdefgh1234').name).to.equal('Club');
        expect(second.top('abcdefgh1234', 10)).to.eql([{rank: 1, name: '__proto__', mass: 33}]);
        expect(second.getArena('constructor')).to.equal(null);
        expect(second.getArena('__proto__')).to.equal(null);
    });

    it('should stay bounded and keep the best scores', () => {
        const store = new Store(tempFile(), limits);
        ['a', 'b', 'c', 'd', 'e'].forEach((name, i) => store.record('public', name, 10 + i));
        store.record('public', 'low', 1);
        expect(store.top('public', 10).map((entry) => entry.name)).to.eql(['e', 'd', 'c']);
    });

    it('should not keep an arena it could not save', () => {
        const file = tempFile();
        fs.mkdirSync(file + '.tmp');
        const store = new Store(file, limits);
        const error = console.error;
        console.error = () => {};
        try {
            expect(store.addArena({id: 'abcdefgh1234', name: 'Club', createdAt: 'x'})).to.equal(false);
        } finally {
            console.error = error;
        }
        expect(store.arenaCount).to.equal(0);
    });

    it('should expire only arenas not played in for the whole period', () => {
        let now = new Date('2026-11-28T00:00:00Z');
        const store = new Store(tempFile(), limits, () => now);
        const add = (id, expires) => store.addArena({id, name: 'x', createdAt: now.toISOString(), expires});
        add('unused000000', true);
        add('played000000', true);
        add('stale0000000', true);
        store.markUsed('stale0000000');
        add('kept00000000', false);
        add('open00000000', true);
        now = new Date('2026-11-28T01:30:00Z');
        store.markUsed('played000000');
        now = new Date('2026-11-28T02:00:00Z');
        store.pruneUnused(3600000, (id) => id === 'open00000000');
        expect([...store.arenas.keys()]).to.eql(['played000000', 'kept00000000', 'open00000000']);
    });

    it('should move an unreadable file aside instead of failing', () => {
        const file = tempFile();
        fs.writeFileSync(file, '{not json');
        const error = console.error;
        console.error = () => {};
        let store;
        try {
            store = new Store(file, limits);
        } finally {
            console.error = error;
        }
        expect(store.arenaCount).to.equal(0);
        expect(fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.corrupt-'))).to.have.length(1);
    });
});
