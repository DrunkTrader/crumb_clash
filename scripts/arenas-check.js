/*
 * Drives arenas, bots, caps and the weekly board on a running development server.
 *
 *   DEV_MOCK_PI=true MAX_PLAYERS_PER_ADDRESS=1000 MAX_ARENAS_PER_ADDRESS=1000 \
 *     PORT=3101 node bin/server/server.js        (one terminal)
 *   node scripts/arenas-check.js                 (another; URL=... to override)
 *
 * RUN_SECONDS sets the length of the soak step (default 60).
 */
const io = require('socket.io-client');
const config = require('../config');

const URL = process.env.URL || 'http://localhost:3101';
const RUN_SECONDS = Number(process.env.RUN_SECONDS || 60);
const limits = config.limits;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
const check = (label, ok, detail = '') => {
    if (!ok) failures++;
    console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail === '' ? '' : '  [' + detail + ']'));
};

const api = async (path, options) => {
    const response = await fetch(URL + path, options);
    const text = await response.text();
    let body = text;
    try {
        body = JSON.parse(text);
    } catch (err) {
        // not JSON
    }
    return { status: response.status, body };
};

const createArena = async (name) => (await api('/api/dev/arenas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
})).body;

const board = async (id) => (await api('/api/arenas/' + id + '/leaderboard')).body;

const connect = (arena) => new Promise((resolve, reject) => {
    const query = { type: 'player' };
    if (arena !== undefined) query.arena = arena;
    const socket = io(URL, { query, transports: ['websocket'], reconnection: false, forceNew: true });
    const state = { updates: 0, rips: 0, welcomes: 0, kicks: [], names: new Set(), ids: new Set(), live: [], disconnected: false };
    socket.state = state;
    const see = (players) => players.forEach((p) => {
        state.names.add(p.name);
        state.ids.add(p.id);
    });
    socket.on('serverTellPlayerMove', (me, players) => {
        state.updates++;
        see(players);
    });
    socket.on('leaderboard', (data) => {
        state.live = data.leaderboard;
        see(data.leaderboard);
    });
    socket.on('welcome', () => state.welcomes++);
    socket.on('RIP', () => state.rips++);
    socket.on('kick', (reason) => state.kicks.push(reason));
    socket.on('disconnect', () => { state.disconnected = true; });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
});

// Joins and keeps the player alive, wandering.
const join = async (arena, name) => {
    const socket = await connect(arena);
    const enter = () => {
        socket.emit('respawn');
        socket.emit('gotit', { name, screenWidth: 2560, screenHeight: 1600 });
    };
    enter();
    socket.on('RIP', () => setTimeout(enter, 700));
    let ticks = 0;
    let target = { x: 0, y: 0 };
    socket.heartbeat = setInterval(() => {
        if (ticks++ % 20 === 0) target = { x: Math.random() * 600 - 300, y: Math.random() * 600 - 300 };
        socket.emit('0', target);
    }, 100);
    return socket;
};

const stop = (...sockets) => sockets.forEach((socket) => {
    clearInterval(socket.heartbeat);
    socket.close();
});

const isolation = async () => {
    const one = await createArena('Check one');
    const two = await createArena('Check two');
    check('dev route creates arenas with url-safe ids', /^[A-Za-z0-9_-]{8,}$/.test(one.id) && one.id !== two.id &&
        one.url === '/?arena=' + one.id, 'id length ' + String(one.id).length);

    const players = [await join(undefined, 'inPublic'), await join(one.id, 'inOne'), await join(two.id, 'inTwo')];
    await sleep(4000);
    const names = ['inPublic', 'inOne', 'inTwo'];
    players.forEach((socket, i) => {
        const others = names.filter((name, j) => j !== i && socket.state.names.has(name));
        const sharedIds = players.filter((other) => other !== socket && socket.state.ids.has(other.id));
        check(names[i] + ' sees no player of another arena', socket.state.updates > 50 && others.length === 0 &&
            sharedIds.length === 0, 'updates=' + socket.state.updates + ' leaked=' + (others.join() || 'none'));
    });

    const live = players[1].state.live.map((entry) => entry.name);
    check('a lone human is joined by bots up to ' + config.bots.count, live.length === config.bots.count &&
        live.filter((name) => name.startsWith('Bot ')).length === config.bots.count - 1, live.join(', '));

    const weekly = await board(one.id);
    check('weekly board has the human and no bots', weekly.entries.length === 1 && weekly.entries[0].name === 'inOne' &&
        /^\d{4}-W\d\d$/.test(weekly.week), JSON.stringify(weekly));
    stop(...players);
    await sleep(300);
};

const unknown = async () => {
    for (const id of ['nope1234abcd', '__proto__', 'constructor', 'x', '']) {
        const socket = await connect(id);
        await sleep(300);
        check('unknown arena ' + JSON.stringify(id) + ' is explained and disconnected',
            socket.state.kicks.join() === 'Arena not found.' && socket.state.disconnected, socket.state.kicks.join());
        socket.close();
    }
    const missing = await api('/api/arenas/nope1234abcd/leaderboard');
    const invalid = await api('/api/arenas/x/leaderboard');
    check('leaderboard of an unknown arena is 404, of a bad id 400', missing.status === 404 && invalid.status === 400,
        missing.status + ' ' + JSON.stringify(missing.body) + ', ' + invalid.status);
    const broken = await api('/api/dev/arenas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    check('malformed JSON gets a plain error', broken.status === 400 && broken.body.error === 'Bad request.',
        broken.status + ' ' + JSON.stringify(broken.body));
    const bad = await createArena('<script>');
    check('a bad arena name is refused', typeof bad.error === 'string', bad.error);
};

const doublePlay = async () => {
    const socket = await connect();
    socket.on('welcome', () => socket.emit('gotit', { name: 'eager' }));
    socket.emit('respawn');
    socket.emit('respawn');
    socket.heartbeat = setInterval(() => socket.emit('0', { x: 0, y: 0 }), 200);
    await sleep(1000);
    check('Play pressed twice keeps the player connected', socket.state.welcomes === 2 && !socket.state.disconnected &&
        socket.state.updates > 20, 'welcomes=' + socket.state.welcomes + ' updates=' + socket.state.updates);
    stop(socket);
};

const caps = async () => {
    const one = await createArena('Cap one');
    const two = await createArena('Cap two');
    const first = [];
    for (let i = 0; i < limits.maxPlayersPerArena + 2; i++) first.push(await join(one.id, 'a' + i));
    await sleep(500);
    const arenaFull = first.filter((s) => s.state.kicks.includes('Game is full, try again later.'));
    check('players over the per-arena cap are refused', arenaFull.length === 2, arenaFull.length + ' of ' + first.length);

    const second = [];
    const room = limits.maxPlayers - limits.maxPlayersPerArena;
    for (let i = 0; i < room + 2; i++) second.push(await join(two.id, 'b' + i));
    await sleep(500);
    const allFull = second.filter((s) => s.state.kicks.includes('All arenas are full, try again later.'));
    check('players over the total cap are refused', allFull.length === 2, allFull.length + ' of ' + second.length);
    stop(...first, ...second);
    await sleep(500);

    const sockets = [];
    for (let i = 0; i < limits.maxActiveArenas; i++) {
        const arena = await createArena('Busy ' + i);
        sockets.push(await join(arena.id, 'busy' + i));
    }
    await sleep(500);
    const busy = sockets.filter((s) => s.state.kicks.includes('Too many arenas are busy, try again later.'));
    check('arenas over the active cap are refused', busy.length === 1, busy.length + ' of ' + sockets.length);
    const guest = await join(undefined, 'guest');
    await sleep(500);
    check('the public arena still opens then', guest.state.updates > 0 && !guest.state.disconnected);
    const began = guest.state.updates;
    await sleep(5000);
    const rate = (guest.state.updates - began) / 5;
    check('updates keep coming with every arena running', rate > 25, rate + ' updates/s, 40 nominal');
    stop(guest, ...sockets);
    await sleep(500);
};

const soak = async () => {
    const arena = await createArena('Soak');
    const players = [await join(undefined, 'soakPublic'), await join(arena.id, 'soakPrivate')];
    const sizes = [];
    for (let i = 0; i < RUN_SECONDS; i++) {
        await sleep(1000);
        for (const socket of players) if (socket.state.live.length) sizes.push(socket.state.live.length);
    }
    check(RUN_SECONDS + ' s run: both players served throughout', players.every((s) => !s.state.disconnected &&
        s.state.updates > RUN_SECONDS * 20), players.map((s) => 'updates=' + s.state.updates + ' deaths=' + s.state.rips).join(', '));
    check('live board stays around ' + config.bots.count + ' entities', Math.min(...sizes) >= config.bots.count - 2 &&
        Math.max(...sizes) <= config.bots.count, Math.min(...sizes) + '..' + Math.max(...sizes));
    const weekly = [await board('public'), await board(arena.id)];
    check('no bot is on a weekly board', weekly.every((b) => b.entries.every((e) => !e.name.startsWith('Bot '))),
        weekly.map((b) => b.entries.slice(0, 3).map((e) => e.name + ':' + e.mass).join(' ')).join(' | '));
    check('server still answers', (await api('/')).status === 200);
    stop(...players);
};

const main = async () => {
    await isolation();
    await unknown();
    await doublePlay();
    await caps();
    await soak();
    console.log(failures ? failures + ' check(s) failed' : 'All checks passed');
    process.exit(failures ? 1 : 0);
};

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
