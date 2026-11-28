/*
 * Starts the built server against a fake Pi API on this machine and drives
 * sign-in, the host fee, a signed-in join and the headers. Stops it afterwards.
 *
 *   npx gulp build
 *   node scripts/pi-check.js            (PORT=... to override 3101)
 */
const {spawn} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const io = require('socket.io-client');
const {startFakePi, FAKE_KEY} = require('./fake-pi');

const PORT = process.env.PORT || '3101';
const URL = 'http://localhost:' + PORT;
const SERVER = path.join(__dirname, '..', 'bin', 'server', 'server.js');
const ACCESS = 'check-access-token-value';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
let log = '';
const check = (label, ok, detail = '') => {
    if (!ok) failures++;
    console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail === '' ? '' : '  [' + detail + ']'));
};

// Only what is listed here reaches the server, so a real key in the shell cannot.
const startServer = async (env) => {
    const child = spawn(process.execPath, [SERVER], {
        env: {PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT, BOTS: '0', ...env}
    });
    const exited = new Promise((resolve) => child.on('exit', resolve));
    const collect = (chunk) => { log += chunk; };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
        await sleep(100);
        try {
            await fetch(URL + '/api/config');
            return {exited, stop: async () => { child.kill(); await exited; }};
        } catch (err) {
            // not listening yet
        }
    }
    child.kill();
    return {exited, stop: async () => {}, failed: true};
};

const call = async (route, {method = 'GET', body, token} = {}) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(URL + route, {method, headers, body: body && JSON.stringify(body)});
    const text = await response.text();
    if (text.includes(FAKE_KEY)) check('no response contains the key: ' + route, false);
    let data = text;
    try {
        data = JSON.parse(text);
    } catch (err) {
        // not JSON
    }
    return {status: response.status, body: data, headers: response.headers};
};

const post = (route, token, body) => call(route, {method: 'POST', token, body});

// Joins and reports what the server says about this player.
const play = (arena, auth, name) => new Promise((resolve) => {
    const socket = io(URL, {query: {type: 'player', arena}, auth, transports: ['websocket'],
        reconnection: false, forceNew: true});
    const seen = {kick: null, me: null};
    const done = () => {
        socket.close();
        resolve(seen);
    };
    socket.on('connect', () => {
        socket.emit('respawn');
        socket.emit('gotit', {name, screenWidth: 800, screenHeight: 600});
    });
    socket.on('serverTellPlayerMove', (me) => {
        seen.me = me;
        // Long enough for the score to be recorded.
        setTimeout(done, 300);
    });
    socket.on('kick', (reason) => {
        seen.kick = reason;
        done();
    });
    setTimeout(done, 4000);
});

const main = async () => {
    const fake = await startFakePi();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-check-'));
    const env = {PI_API_KEY: FAKE_KEY, PI_API_BASE: fake.url, DATA_DIR: dir};
    let server = await startServer(env);
    try {
        const config = await call('/api/config');
        check('config says Pi mode and no secrets', JSON.stringify(config.body) === '{"mode":"pi","sandbox":true,"fee":0.5}',
            JSON.stringify(config.body));
        const page = await call('/');
        check('framing headers', page.headers.get('content-security-policy').includes('*.pinet.com') &&
            page.headers.get('x-frame-options') === null, page.headers.get('content-security-policy'));
        check('privacy page', (await call('/privacy')).status === 200);
        check('dev routes absent', (await post('/api/dev/arenas', null, {name: 'x'})).status === 404 &&
            (await post('/api/dev/payments', null, {})).status === 404);

        fake.users.set(ACCESS, {uid: 'uid-host', username: 'host_pioneer'});
        const session = await post('/api/session', null, {accessToken: ACCESS});
        const token = session.body.token;
        check('sign-in through /me', session.status === 201 && session.body.username === 'host_pioneer',
            session.status);

        fake.addPayment('cheap', 'uid-host', {amount: 0.001});
        fake.addPayment('theirs', 'uid-other');
        fake.addPayment('gone', 'uid-host', {status: {cancelled: true}});
        for (const [id, status] of [['cheap', 400], ['theirs', 403], ['gone', 409]]) {
            const refused = await post('/api/payments/approve', token, {paymentId: id});
            check('refused: ' + id, refused.status === status, refused.status + ' ' + refused.body.error);
        }

        fake.addPayment('good', 'uid-host', {metadata: {purpose: 'create_arena', arenaName: 'Checked club'}});
        check('approve', (await post('/api/payments/approve', token, {paymentId: 'good'})).status === 200);
        check('complete before paying is refused',
            (await post('/api/payments/complete', token, {paymentId: 'good', txid: 'tx-good'})).status === 400);
        const txid = fake.pay('good');
        const attempts = await Promise.all([1, 2, 3, 4, 5].map(() =>
            post('/api/payments/complete', token, {paymentId: 'good', txid})));
        const ids = new Set(attempts.map((a) => a.body.arena && a.body.arena.id));
        const arena = attempts[0].body.arena;
        check('five completions at once give one arena', ids.size === 1 && attempts.every((a) => a.status === 200),
            [...ids].length + ' id(s), ' + arena.name);

        const host = await play(arena.id, {token}, 'Somebody else');
        check('signed-in join takes the name from Pi', host.me !== null && host.me.name === 'host_pioneer' &&
            host.me.signedIn === true, host.me && host.me.name);
        const guest = await play(arena.id, {}, 'host_pioneer');
        check('a guest with the same name is not marked', guest.me !== null && !guest.me.signedIn);
        const bad = await play(arena.id, {token: 'x'.repeat(43)}, 'x');
        check('a made-up session is refused', /sign-in has expired/.test(bad.kick), bad.kick);
        const board = await call('/api/arenas/' + arena.id + '/leaderboard');
        check('board keeps the two apart and shows no ids', board.body.entries.length === 2 &&
            board.body.entries.filter((e) => e.signedIn).length === 1 && !JSON.stringify(board.body).includes('uid-'),
        JSON.stringify(board.body.entries));

        await sleep(2500);
        await server.stop();
        server = await startServer(env);
        check('old session ends with a restart', (await call('/api/session', {token})).status === 401);
        const again = (await post('/api/session', null, {accessToken: ACCESS})).body.token;
        const replay = await post('/api/payments/complete', again, {paymentId: 'good', txid});
        check('replay after restart gives the same arena', replay.status === 200 && replay.body.arena.id === arena.id);
        const mine = await call('/api/me/arenas', {token: again});
        check('the host owns exactly one arena', mine.body.arenas.length === 1);

        const keyed = fake.calls.filter((c) => c.path !== '/v2/me').every((c) => c.authorization === 'Key ' + FAKE_KEY);
        check('Pi calls: Bearer for /me, Key for payments', keyed,
            [...new Set(fake.calls.map((c) => c.method + ' ' + c.path.replace(/good|cheap|theirs|gone/, '{id}')))].join(', '));
        await server.stop();

        check('server log has no key, access token or session token', ![FAKE_KEY, ACCESS, token, again, 'host_pioneer']
            .some((secret) => log.includes(secret)));

        const refusing = await startServer({NODE_ENV: 'production', DATA_DIR: dir});
        check('production without TRUST_PROXY refuses to start', refusing.failed === true &&
            await refusing.exited === 1 && log.includes('TRUST_PROXY must be set'));
        server = await startServer({NODE_ENV: 'production', TRUST_PROXY: 'false', DEV_MOCK_PI: 'true', DATA_DIR: dir});
        const off = await call('/api/config');
        check('mock is ignored in production; no key means off', off.body.mode === 'off' &&
            (await post('/api/session', null, {accessToken: 'mock:x'})).status === 503 &&
            (await post('/api/dev/arenas', null, {name: 'x'})).status === 404, JSON.stringify(off.body));
        const free = await play('public', {}, 'guest');
        check('guest play still works then', free.me !== null && free.kick === null);
    } finally {
        await server.stop();
        await fake.close();
        fs.rmSync(dir, {recursive: true, force: true});
    }
    console.log(failures ? failures + ' check(s) failed' : 'All checks passed');
    process.exit(failures ? 1 : 0);
};

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
