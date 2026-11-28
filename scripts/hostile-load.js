/*
 * Overload scenarios for hostile-input.js: clients that never read, send too
 * much, never join or are too many.
 * Set SERVER_PID to also check the server's memory.
 */
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const { execSync } = require('child_process');
const config = require('../config');

const limits = config.limits;
const MAX_MEMORY_MB = 400;

// A masked websocket frame with a payload under 64 KiB.
const frame = (text, opcode = 1) => {
    const payload = Buffer.from(text);
    const mask = crypto.randomBytes(4);
    const head = payload.length < 126 ?
        Buffer.from([0x80 | opcode, 0x80 | payload.length]) :
        Buffer.from([0x80 | opcode, 0xfe, payload.length >> 8, payload.length & 255]);
    return Buffer.concat([head, mask, Buffer.from(payload.map((byte, i) => byte ^ mask[i % 4]))]);
};

// Resident memory of the server in MB, or null when it cannot be read.
const memoryMB = () => {
    const pid = Number(process.env.SERVER_PID);
    if (!pid) return null;
    if (process.platform === 'win32') {
        const row = execSync('tasklist /FI "PID eq ' + pid + '" /FO CSV /NH').toString().trim();
        const field = row.split('","')[4];
        return field ? Math.round(Number(field.replace(/\D/g, '')) / 1024) : null;
    }
    const match = /VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8'));
    return match ? Math.round(Number(match[1]) / 1024) : null;
};

module.exports = ({ URL, sleep, check, serverUp, connect, join }) => {
    const target = new globalThis.URL(URL);

    // Upgrades to a websocket and then never reads again.
    const deaf = () => new Promise((resolve, reject) => {
        const socket = net.connect(Number(target.port), target.hostname, () => {
            socket.write('GET /socket.io/?EIO=4&transport=websocket&type=player HTTP/1.1\r\nHost: x\r\n' +
                'Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' +
                crypto.randomBytes(16).toString('base64') + '\r\nSec-WebSocket-Version: 13\r\n\r\n');
        });
        socket.on('error', () => socket.destroy());
        socket.once('error', reject);
        socket.once('data', async () => {
            socket.pause();
            socket.write(frame('40'));
            await sleep(50);
            resolve(socket);
        });
    });

    // Keeps a player alive and counts the updates it gets.
    const observe = async () => {
        const socket = await join({ name: 'observer', screenWidth: 800, screenHeight: 600 });
        socket.heartbeat = setInterval(() => socket.emit('0', { x: 0, y: 0 }), 200);
        return socket;
    };
    const stop = (socket) => {
        clearInterval(socket.heartbeat);
        socket.close();
    };

    // Waits until the server has cut every socket, feeding each one meanwhile.
    const holdUntilCut = async (sockets, send, intervalMs, timeoutMs) => {
        const began = Date.now();
        let peak = memoryMB();
        const timer = setInterval(() => sockets.filter((s) => !s.destroyed).forEach(send), intervalMs);
        while (Date.now() - began < timeoutMs && !sockets.every((s) => s.destroyed)) {
            await sleep(1000);
            const now = memoryMB();
            if (now) peak = Math.max(peak, now);
        }
        clearInterval(timer);
        const cut = sockets.filter((s) => s.destroyed).length;
        sockets.forEach((s) => s.destroy());
        return { cut, peak, seconds: Math.round((Date.now() - began) / 1000) };
    };

    const checkMemory = (peak) => {
        if (peak === null) {
            console.log('SKIP server memory (set SERVER_PID to check it)');
            return;
        }
        check('server memory stays bounded', peak < MAX_MEMORY_MB, 'peak=' + peak + 'MB');
    };

    const nonReaders = async () => {
        const observer = await observe();
        const sockets = [];
        for (let i = 0; i < 40; i++) {
            const socket = await deaf();
            socket.write(frame('42["respawn"]'));
            socket.write(frame('42["gotit",{"name":"deaf","screenWidth":2560,"screenHeight":1600}]'));
            sockets.push(socket);
        }
        const before = observer.state.moves;
        const result = await holdUntilCut(sockets, (s) => {
            s.write(frame('42["0",{"x":0,"y":0}]'));
            s.write(frame('3'));
        }, 1000, 90000);
        const rate = (observer.state.moves - before) / result.seconds;
        check('players that stop reading are disconnected', result.cut === sockets.length,
            result.cut + '/' + sockets.length + ' after ' + result.seconds + ' s');
        checkMemory(result.peak);
        check('a reading player is unaffected meanwhile', !observer.state.disconnected && rate > 20,
            Math.round(rate) + ' updates/s');
        stop(observer);
    };

    // Websocket pings are answered by the library, past the game's own queue.
    // Paced, because the library itself cuts a large burst: this tests our budget.
    const pingFlood = async () => {
        const socket = await deaf();
        let told = false;
        socket.on('data', (data) => { told = told || data.includes('Too many messages.'); });
        socket.resume();
        const pings = Buffer.concat(Array.from({ length: 40 }, () => frame('p', 9)));
        const result = await holdUntilCut([socket], (s) => s.write(pings), 20, 30000);
        check('a websocket ping flood is rate limited', result.cut === 1 && told,
            'after ' + result.seconds + ' s');
        check('server up after the ping flood', await serverUp());
    };

    const flooders = async () => {
        for (const [label, send] of [
            ['event flood', (s) => s.emit('0', { x: 1, y: 1 })],
            ['unknown event flood', (s) => s.emit('nonsense')],
            ['join request flood', (s) => s.emit('respawn')]
        ]) {
            const socket = await join();
            for (let i = 0; i < limits.messageBurst + 500; i++) send(socket);
            await sleep(1500);
            check(label + ' is disconnected', socket.state.disconnected &&
                socket.state.kicks.includes('Too many messages.'), socket.state.kicks.join());
            socket.close();
        }
    };

    // As fast as a 240 Hz screen, plus the other things a player does.
    const normalPlayer = async () => {
        const socket = await join();
        const began = Date.now();
        let sent = 0;
        const timer = setInterval(() => {
            for (const due = (Date.now() - began) * 0.24; sent < due; sent++) socket.emit('0', { x: 10, y: 10 });
        }, 4);
        const actions = setInterval(() => {
            socket.emit('1');
            socket.emit('2');
            socket.emit('windowResized', { screenWidth: 800, screenHeight: 600 });
        }, 100);
        await sleep(15000);
        clearInterval(timer);
        clearInterval(actions);
        check('a 240 Hz player is not limited', !socket.state.disconnected && socket.state.kicks.length === 0,
            sent + ' moves in 15 s');
        socket.close();
    };

    const unwelcomedJoin = async () => {
        const socket = await connect();
        socket.emit('gotit', { name: 'uninvited' });
        await sleep(300);
        check('joining without a welcome is ignored', !socket.state.disconnected && socket.state.moves === 0,
            'updates=' + socket.state.moves);
        socket.close();
    };

    const joinTimeout = async () => {
        const idle = await connect();
        await sleep(limits.joinTimeoutMs + 1500);
        check('a connection that never joins is closed', idle.state.disconnected &&
            idle.state.kicks.length === 1, idle.state.kicks.join());
        idle.close();
    };

    const polling = async () => {
        const response = await fetch(URL + '/socket.io/?EIO=4&transport=polling&type=player');
        check('long-polling is refused', response.status === 400, 'status=' + response.status);
    };

    const caps = async () => {
        const players = [];
        for (let i = 0; i < limits.maxPlayersPerArena + 5; i++) {
            const socket = await connect();
            socket.emit('respawn');
            socket.emit('gotit', { name: 'crowd' });
            socket.heartbeat = setInterval(() => socket.emit('0', { x: 0, y: 0 }), 1000);
            players.push(socket);
        }
        await sleep(500);
        const turnedAway = players.filter((s) => s.state.kicks.includes('Game is full, try again later.'));
        check('players over the cap are told and disconnected', turnedAway.length === 5 &&
            turnedAway.every((s) => s.state.disconnected), turnedAway.length + ' refused of ' + players.length);
        players.forEach(stop);
        await sleep(500);

        const sockets = [];
        for (let i = 0; i < limits.maxConnections + 5; i++) sockets.push(await connect());
        await sleep(500);
        const full = sockets.filter((s) => s.state.kicks.includes('Server is full, try again later.'));
        check('connections over the cap are told and disconnected', full.length === 5 &&
            full.every((s) => s.state.disconnected), full.length + ' refused of ' + sockets.length);
        sockets.forEach((s) => s.close());
        await sleep(500);
    };

    return async () => {
        await polling();
        await unwelcomedJoin();
        await caps();
        await flooders();
        await normalPlayer();
        await joinTimeout();
        await pingFlood();
        await nonReaders();
    };
};
