/*
 * Throws hostile socket traffic at a running server and checks that it survives,
 * shows no more of the map than allowed and moves nobody faster.
 *
 *   MAX_PLAYERS_PER_ADDRESS=1000 PORT=3101 node bin/server/server.js   (one terminal)
 *   npm run test:hostile                         (another; URL=... to override)
 */
const io = require('socket.io-client');
const config = require('../config');
const loadScenarios = require('./hostile-load');

const URL = process.env.URL || 'http://localhost:3101';
const WS_URL = URL.replace(/^http/, 'ws') + '/socket.io/?EIO=4&transport=websocket&type=player';
// Base speed is 6.25 px per tick at 60 ticks a second (375 px/s), plus timer jitter.
const MAX_SPEED = 450;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;

const check = (label, ok, detail = '') => {
    if (!ok) failures++;
    console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? '  [' + detail + ']' : ''));
};

const serverUp = async () => {
    try {
        return (await fetch(URL + '/')).status === 200;
    } catch (err) {
        return false;
    }
};

const connect = (type = 'player') => new Promise((resolve, reject) => {
    const socket = io(URL, { query: { type }, transports: ['websocket'], reconnection: false, forceNew: true });
    socket.state = { moves: 0, last: null, kicks: [], events: new Set(), disconnected: false };
    socket.onAny((event, ...args) => {
        socket.state.events.add(event);
        if (event === 'serverTellPlayerMove') {
            const [player, players, food] = args;
            socket.state.moves++;
            socket.state.last = { player, players, food };
        }
        if (event === 'kick') socket.state.kicks.push(args[0]);
    });
    socket.on('disconnect', () => { socket.state.disconnected = true; });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
});

const join = async (data = { name: 'tester', screenWidth: 800, screenHeight: 600 }) => {
    const socket = await connect();
    socket.emit('respawn');
    socket.emit('gotit', data);
    await sleep(200);
    return socket;
};

// Largest distance from the player, per axis, of any food the server sent,
// measured to the near edge of the food.
const reach = ({ player, food }) => food.reduce((max, f) => ({
    x: Math.max(max.x, Math.abs(f.x - player.x) - f.radius),
    y: Math.max(max.y, Math.abs(f.y - player.y) - f.radius)
}), { x: 0, y: 0 });

const withinCap = (snapshot) => {
    const r = reach(snapshot);
    return snapshot.food.length > 0 && r.x <= config.screen.maxWidth / 2 && r.y <= config.screen.maxHeight / 2;
};

const describeView = (snapshot) => {
    const r = reach(snapshot);
    return 'food=' + snapshot.food.length + ' reachX=' + Math.round(r.x) + ' reachY=' + Math.round(r.y);
};

// Steers towards the middle of the map (so no wall gets in the way) and
// returns the average speed in px/s.
const speedFor = async (socket, magnitude) => {
    const start = socket.state.last.player;
    const sx = start.x < config.gameWidth / 2 ? 1 : -1;
    const sy = start.y < config.gameHeight / 2 ? 1 : -1;
    const target = { x: sx * magnitude, y: sy * magnitude };
    socket.emit('0', target);
    await sleep(100);
    const from = socket.state.last.player;
    const began = Date.now();
    await sleep(800);
    const to = socket.state.last.player;
    return Math.hypot(to.x - from.x, to.y - from.y) / ((Date.now() - began) / 1000);
};

const preJoin = async () => {
    const socket = await connect();
    for (const event of ['0', '1', '2', 'windowResized']) {
        socket.emit(event);
        socket.emit(event, null);
        socket.emit(event, { x: 1, y: 1, screenWidth: 1e9, screenHeight: 1e9 });
    }
    await sleep(300);
    check('events before join are ignored', await serverUp() && socket.state.moves === 0 &&
        !socket.state.disconnected, 'updates=' + socket.state.moves);
    socket.close();
};

const badJoins = async () => {
    const payloads = [undefined, null, 5, 'name', [], {}, { name: null }, { name: 5 },
        { name: {} }, { name: { toString: null } }, { name: ['a'] }, { name: 'a b' },
        { name: '<img src=x>' }, { name: 'a'.repeat(26) }];
    let refused = 0;
    for (const payload of payloads) {
        const socket = await connect();
        socket.emit('gotit', payload);
        socket.emit('gotit', { name: 'sneaky' }); // queued behind the refusal
        await sleep(100);
        if (socket.state.kicks.length === 1 && socket.state.disconnected && socket.state.moves === 0) refused++;
        socket.close();
    }
    check('bad join payloads are refused', refused === payloads.length, refused + '/' + payloads.length);
    check('server up after bad joins', await serverUp());
};

const mapReveal = async () => {
    const huge = await join({ name: 'greedy', screenWidth: 1e308, screenHeight: 1e308 });
    check('huge screen on join is capped', withinCap(huge.state.last), describeView(huge.state.last));

    huge.emit('windowResized', { screenWidth: 100000, screenHeight: 100000 });
    await sleep(200);
    check('huge screen on resize is capped', withinCap(huge.state.last), describeView(huge.state.last));

    for (const bad of [undefined, null, 'x', [], {}, { screenWidth: '99999', screenHeight: null },
        { screenWidth: {}, screenHeight: [99999] }]) {
        huge.emit('windowResized', bad);
    }
    await sleep(200);
    check('garbage resize keeps the capped view', withinCap(huge.state.last) && !huge.state.disconnected,
        describeView(huge.state.last));

    const from = huge.state.last.player;
    huge.emit('respawn');
    await sleep(200);
    const to = huge.state.last.player;
    check('respawn while alive is ignored', !huge.state.disconnected &&
        Math.hypot(to.x - from.x, to.y - from.y) < MAX_SPEED / 2 && to.massTotal >= from.massTotal - 1,
        'moved=' + Math.round(Math.hypot(to.x - from.x, to.y - from.y)));
    huge.close();

    const spectator = await connect('spectator');
    spectator.emit('gotit');
    await sleep(300);
    check('spectator connections get no map data', spectator.state.events.size === 0 && spectator.state.disconnected);
    spectator.close();
};

const movement = async () => {
    const socket = await join();
    for (const [label, magnitude] of [['normal', 300], ['1e308', 1e308], ['arrow keys (MAX_VALUE)', Number.MAX_VALUE]]) {
        const speed = await speedFor(socket, magnitude);
        check('speed with ' + label + ' target', speed > 100 && speed <= MAX_SPEED, Math.round(speed) + ' px/s');
    }

    const bad = [undefined, null, 5, 'up', [], {}, { x: 'NaN', y: 'Infinity' }, { x: '1e9', y: '1e9' },
        { x: null, y: null }, { x: NaN, y: Infinity }, { x: [1e9], y: {} }, { x: 1e9 },
        { x: { valueOf: null }, y: 1 }];
    for (const target of bad) {
        socket.emit('0', target);
        socket.emit('1', target);
        socket.emit('2', target);
    }
    await sleep(400);
    const { player } = socket.state.last;
    check('garbage targets leave a finite position', Number.isFinite(player.x) && Number.isFinite(player.y) &&
        player.cells.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.mass)) &&
        !socket.state.disconnected, 'x=' + Math.round(player.x) + ' y=' + Math.round(player.y));

    socket.emit('pass', ['DEFAULT']);
    socket.emit('kick', ['tester']);
    socket.emit('playerChat', { sender: 'a', message: 'b' });
    socket.emit('playerChat', null);
    await sleep(200);
    check('removed admin and chat events do nothing', await serverUp() && !socket.state.disconnected &&
        !socket.state.events.has('serverMSG') && !socket.state.events.has('serverSendPlayerChat'));

    const waiting = await connect();
    waiting.emit('respawn');
    for (let i = 0; i < 50; i++) {
        waiting.emit('1');
        waiting.emit('2');
    }
    await sleep(200);
    check('a player who is not in the world gets no updates', await serverUp() && waiting.state.moves === 0);
    waiting.close();

    socket.emit('gotit', { name: 'tester' });
    socket.emit('gotit', { name: 'tester' });
    await sleep(200);
    check('a second join on a live player is ignored', await serverUp() && !socket.state.disconnected);
    socket.close();
};

// Raw Engine.IO frames: things the client library cannot be made to send.
const rawFrames = (frames) => new Promise((resolve) => {
    const ws = new WebSocket(WS_URL);
    const result = { closed: false };
    ws.addEventListener('message', ({ data }) => {
        if (String(data).startsWith('0')) ws.send('40');
        if (String(data).startsWith('40')) {
            frames.forEach((frame) => ws.send(frame));
            setTimeout(() => {
                result.closed = ws.readyState !== WebSocket.OPEN;
                ws.close();
                resolve(result);
            }, 400);
        }
    });
});

const raw = async () => {
    const infinite = '{"x":1e999,"y":-1e999,"screenWidth":1e999,"screenHeight":1e999,"name":"raw"}';
    await rawFrames(['42["respawn"]', '42["gotit",' + infinite + ']', '42["0",' + infinite + ']',
        '42["windowResized",' + infinite + ']', '42["1"]', '42["2"]']);
    check('server up after Infinity (1e999) payloads', await serverUp());

    await rawFrames(['42["error","boom"]', '42["error"]']);
    check('server up after "error" events', await serverUp());
    await rawFrames(['42["disconnect"]']);
    await rawFrames(['42["newListener","x"]']);
    await rawFrames(['42["__proto__",{}]', '42["constructor"]', '421["gotit"]', '422["0"]', '423["windowResized"]']);
    await rawFrames(['42{"not":"an array"}']);
    await rawFrames(['42["0",']);
    await rawFrames(['451-["0",{"_placeholder":true,"num":0}]', Buffer.from([1, 2, 3])]);
    await rawFrames(['garbage', '4', '49999999999["0"]']);
    check('server up after reserved, ack, binary and malformed frames', await serverUp());

    const oversize = await rawFrames(['42["gotit",{"name":"' + 'a'.repeat(100000) + '"}]']);
    check('oversized message closes the connection', oversize.closed && await serverUp());
};

const main = async () => {
    if (!await serverUp()) {
        console.log('No server at ' + URL);
        process.exit(1);
    }
    await sleep(1500); // food is added by the one second game loop
    await preJoin();
    await badJoins();
    await mapReveal();
    await movement();
    await raw();
    await loadScenarios({ URL, sleep, check, serverUp, connect, join })();

    const healthy = await join();
    check('a normal player can still join and receives updates',
        healthy.state.moves > 0 && !healthy.state.disconnected,
        'updates=' + healthy.state.moves);
    healthy.close();

    console.log(failures ? failures + ' check(s) failed' : 'All checks passed');
    process.exit(failures ? 1 : 0);
};

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
