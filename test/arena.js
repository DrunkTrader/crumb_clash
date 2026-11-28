const expect = require('chai').expect;
const {EventEmitter} = require('events');
const config = require('../config');
const bots = require('../src/server/arena/bots');
const {Player} = require('../src/server/map/player');
const {ArenaManager} = require('../src/server/arena/arena-manager');
const {devRoutesAllowed} = require('../src/server/pi/setup');
const {clientAddress} = require('../src/server/lib/address');

const testConfig = {...config, bots: {...config.bots, count: 8}};

// Stands in for the connection guard and records refusals.
const fakeGuard = () => ({
    refused: [],
    requireJoin: () => () => {},
    allowJoin: () => true,
    canReceive: () => true,
    handlerFailed: (event, err) => { throw err; },
    kick(socket) { socket.drop(); },
    refuseFullWorld(socket, reason) {
        this.refused.push(reason);
        socket.drop();
    }
});

const fakeStore = () => ({
    arenas: new Map(),
    recorded: new Set(),
    getArena(id) { return this.arenas.get(id) || null; },
    addArena(arena) { this.arenas.set(arena.id, arena); return true; },
    markUsed() {},
    pruneUnused() {},
    now: () => new Date(),
    get arenaCount() { return this.arenas.size; },
    currentWeek: () => '2026-W48',
    record(arena, name) { this.recorded.add(arena + ':' + name); }
});

let nextId = 0;
const fakeSocket = () => {
    const socket = new EventEmitter();
    socket.id = 'socket' + (++nextId);
    socket.connected = true;
    socket.sent = [];
    socket.emit = (event, ...args) => { socket.sent.push([event, ...args]); };
    socket.send = (event, data) => EventEmitter.prototype.emit.call(socket, event, data);
    socket.drop = () => {
        socket.connected = false;
        socket.send('disconnect');
    };
    return socket;
};

const join = (arena, name, address) => {
    const socket = fakeSocket();
    socket.data = {address};
    arena.addPlayer(socket);
    socket.send('respawn');
    socket.send('gotit', {name});
    return socket;
};

const botsIn = (arena) => arena.map.players.data.filter((player) => player.isBot);

describe('arenas', () => {
    let manager;
    let guard;
    let store;

    beforeEach(() => {
        guard = fakeGuard();
        store = fakeStore();
        manager = new ArenaManager({config: testConfig, guard, store});
    });

    // Running arenas would keep the build alive.
    afterEach(() => manager.live.forEach((arena) => arena.stop()));

    const newArena = () => manager.get(manager.createPrivate('Club').id);

    it('should make unguessable url-safe ids and refuse bad names', () => {
        const {id} = manager.createPrivate('Club');
        expect(id).to.match(/^[A-Za-z0-9_-]{12}$/);
        expect(manager.createPrivate('<b>').error).to.be.a('string');
        expect(manager.createPrivate({}).error).to.be.a('string');
    });

    it('should not know unknown or malformed ids', () => {
        for (const id of ['abcdefgh1234', '__proto__', 'constructor', '', 'x', ['public'], {}, undefined]) {
            expect(manager.get(id)).to.equal(null);
        }
    });

    it('should run only while a human is alive, with bots only then', () => {
        const arena = newArena();
        expect([arena.running, botsIn(arena).length]).to.eql([false, 0]);
        const socket = join(arena, 'Ana');
        expect([arena.running, botsIn(arena).length]).to.eql([true, 7]);
        socket.drop();
        expect([arena.running, arena.map.players.data.length]).to.eql([false, 0]);
        expect(manager.live.has(arena.id)).to.equal(false);
        expect(manager.live.has('public')).to.equal(true);
    });

    it('should remove one bot per human that joins and put it back after', () => {
        const arena = manager.get('public');
        const sockets = [];
        for (let i = 0; i < 10; i++) {
            sockets.push(join(arena, 'p' + i));
            expect(botsIn(arena).length).to.equal(Math.max(0, 7 - i));
        }
        sockets.slice(0, 5).forEach((socket) => socket.drop());
        arena.gameloop();
        expect(botsIn(arena).length).to.equal(3);
    });

    it('should never record a bot', () => {
        const arena = manager.get('public');
        join(arena, 'Ana');
        for (let i = 0; i < 200; i++) {
            arena.thinkBots();
            arena.tickGame();
        }
        arena.sendUpdates();
        expect([...store.recorded]).to.eql(['public:Ana']);
    });

    it('should tell a human who was eaten and cope with a bot being eaten', () => {
        const arena = manager.get('public');
        const socket = join(arena, 'Ana');
        const human = arena.map.players.data.find((player) => !player.isBot);
        const [hunter, prey] = botsIn(arena);
        const place = (player, mass) => {
            player.cells[0].setMass(mass);
            player.massTotal = mass;
            Object.assign(player.cells[0], {x: 2500, y: 2500});
            Object.assign(player, {x: 2500, y: 2500});
        };
        place(hunter, 400);
        place(prey, 10);
        place(human, 10);
        arena.map.viruses.data = [];
        arena.tickGame();
        expect(arena.map.players.data).to.not.include(prey);
        expect(arena.map.players.data).to.not.include(human);
        expect(socket.sent.map(([event]) => event)).to.include('RIP');
        expect(arena.running).to.equal(false);
    });

    it('should ignore a second gotit from a live player', () => {
        const arena = manager.get('public');
        const socket = join(arena, 'Ana');
        socket.send('respawn');
        socket.send('gotit', {name: 'Ana'});
        expect([socket.connected, arena.humanCount()]).to.eql([true, 1]);
    });

    it('should cap players per arena and in total', () => {
        manager.config = {...testConfig, limits: {...testConfig.limits, maxPlayersPerArena: 2, maxPlayers: 3}};
        const first = newArena();
        const second = newArena();
        join(first, 'a');
        join(first, 'b');
        join(first, 'c');
        join(second, 'd');
        join(second, 'e');
        expect(guard.refused).to.eql(['Game is full, try again later.', 'All arenas are full, try again later.']);
        expect(manager.totalHumans()).to.equal(3);
    });

    it('should cap players and private arenas per address, not for others', () => {
        manager.config = {...testConfig, limits: {...testConfig.limits, maxPlayersPerAddress: 3, maxArenasPerAddress: 2}};
        const [first, second, third] = [newArena(), newArena(), newArena()];
        join(first, 'a', 'one');
        join(second, 'b', 'one');
        join(third, 'c', 'one');
        join(first, 'd', 'one');
        join(first, 'e', 'one');
        // The refusal released the arena, so it is looked up again.
        join(manager.get(third.id), 'f', 'two');
        expect(guard.refused).to.eql(['Your network is already playing in too many arenas.',
            'Too many players from your network, try again later.']);
        expect(manager.totalHumans()).to.equal(4);
    });

    it('should report a failed save instead of success', () => {
        store.addArena = () => false;
        expect(manager.createPrivate('Club').unsaved).to.equal(true);
    });

    it('should cap running arenas but always leave room for the public one', () => {
        manager.config = {...testConfig, limits: {...testConfig.limits, maxActiveArenas: 2}};
        join(newArena(), 'a');
        join(newArena(), 'b');
        join(manager.get('public'), 'c');
        expect(guard.refused).to.eql(['Too many arenas are busy, try again later.']);
        expect(manager.get('public').running).to.equal(true);
    });
});

describe('dev route and client address', () => {
    it('should need an explicit opt-in outside production', () => {
        expect(devRoutesAllowed({})).to.equal(false);
        expect(devRoutesAllowed({DEV_MOCK_PI: '1'})).to.equal(false);
        expect(devRoutesAllowed({DEV_MOCK_PI: 'true'})).to.equal(true);
        expect(devRoutesAllowed({DEV_MOCK_PI: 'true', NODE_ENV: 'production'})).to.equal(false);
        expect(devRoutesAllowed({DEV_MOCK_PI: 'true', NODE_ENV: 'Production'})).to.equal(false);
    });

    it('should read X-Forwarded-For only when told to, and only its last entry', () => {
        const handshake = {address: '::ffff:10.0.0.1', headers: {'x-forwarded-for': '1.1.1.1, 2.2.2.2'}};
        expect(clientAddress(handshake, false)).to.equal('10.0.0.1');
        expect(clientAddress(handshake, true)).to.equal('2.2.2.2');
        expect(clientAddress({address: '10.0.0.1', headers: {}}, true)).to.equal('10.0.0.1');
    });

    it('should count an IPv6 /64 as one address', () => {
        const of = (address) => clientAddress({address, headers: {}}, false);
        expect(of('2001:db8:0:1::5')).to.equal(of('2001:0db8:0000:0001:aaaa:bbbb:cccc:dddd'));
        expect(of('2001:db8:0:1::5')).to.not.equal(of('2001:db8:0:2::5'));
    });
});

describe('bots.js', () => {
    const at = (id, x, y, mass) => {
        const player = new Player(id);
        player.init({x, y}, mass);
        return player;
    };
    const decide = (bot, others, food = []) => bots.decide(bot, [bot, ...others], food, testConfig);

    it('should seek the nearest food', () => {
        const target = decide(at('b', 1000, 1000, 20), [], [{x: 1100, y: 1000}, {x: 100, y: 1000}]);
        expect(target.x).to.be.above(0);
        expect(Math.abs(target.y)).to.be.below(1e-6);
    });

    it('should flee a larger cell before eating', () => {
        const target = decide(at('b', 1000, 1000, 20), [at('big', 1200, 1000, 100)], [{x: 1100, y: 1000}]);
        expect(target.x).to.be.below(0);
    });

    it('should chase a clearly smaller cell but not a similar one', () => {
        const food = [{x: 900, y: 1000}];
        expect(decide(at('b', 1000, 1000, 100), [at('small', 1200, 1000, 20)], food).x).to.be.above(0);
        expect(decide(at('b', 1000, 1000, 100), [at('peer', 1200, 1000, 95)], food).x).to.be.below(0);
    });

    it('should not run itself into a wall', () => {
        const bot = at('b', 60, 2500, 20);
        const target = decide(bot, [at('big', 300, 2400, 100)]);
        expect(target.x).to.be.at.least(0);
        expect(Math.hypot(target.x, target.y)).to.be.above(100);
    });

    it('should give names that a player cannot type', () => {
        const bot = bots.createBot({x: 1, y: 1}, testConfig, new Set());
        expect(bot.name).to.match(/^Bot \w+$/);
        expect(/^\w*$/.test(bot.name)).to.equal(false);
    });
});
