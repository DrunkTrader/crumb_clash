const expect = require('chai').expect;
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {EventEmitter} = require('events');
const config = require('../config');
const {startFakePi, FAKE_KEY} = require('../scripts/fake-pi');
const {Store} = require('../src/server/arena/store');
const {ArenaManager} = require('../src/server/arena/arena-manager');
const {addRoutes} = require('../src/server/arena/routes');
const {addPiRoutes, displayName} = require('../src/server/pi/routes');
const {createPiClient} = require('../src/server/pi/pi-client');
const {createSessions} = require('../src/server/pi/sessions');
const {piSetup} = require('../src/server/pi/setup');
const {addPages} = require('../src/server/web');
const {proxyProblem, createProxyWarning} = require('../src/server/lib/proxy');

const quiet = () => {};
const testConfig = {...config, signInBurst: 1000};

describe('Pi sign-in and host fee', () => {
    let fake;
    let dir;
    let app; // {url, server, store, arenas}
    let error;
    const logged = [];

    // The server's HTTP side, on a real store file, talking to the fake Pi.
    const start = async (setup, appConfig = testConfig) => {
        const store = new Store(path.join(dir, 'store.json'), appConfig.leaderboard);
        const arenas = new ArenaManager({config: appConfig, guard: {}, store});
        const web = express();
        addPages(web, path.join(__dirname, '..', 'src', 'client'));
        const mode = setup || {mode: 'pi', sandbox: true,
            client: createPiClient({baseUrl: fake.url, apiKey: FAKE_KEY})};
        addPiRoutes(web, {config: appConfig, setup: mode, store, arenas});
        addRoutes(web, arenas, appConfig, false);
        const server = await new Promise((resolve) => {
            const listening = web.listen(0, '127.0.0.1', () => resolve(listening));
        });
        return {url: 'http://127.0.0.1:' + server.address().port, server, store, arenas};
    };

    const stop = () => new Promise((resolve) => {
        app.server.closeAllConnections();
        app.server.close(resolve);
    });

    // Every response is checked for the key.
    const call = async (route, {method = 'GET', body, token, raw} = {}) => {
        const headers = {};
        if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
        if (token) headers.Authorization = 'Bearer ' + token;
        const response = await fetch(app.url + route,
            {method, headers, body: raw !== undefined ? raw : body && JSON.stringify(body)});
        const text = await response.text();
        expect(text + JSON.stringify([...response.headers])).to.not.include(FAKE_KEY);
        let data = text;
        try {
            data = JSON.parse(text);
        } catch (err) {
            // not JSON
        }
        return {status: response.status, body: data, headers: response.headers};
    };

    const signIn = async (name) => {
        fake.users.set('access-' + name, {uid: 'uid-' + name, username: name});
        const response = await call('/api/session', {method: 'POST', body: {accessToken: 'access-' + name}});
        expect(response.status).to.equal(201);
        return response.body.token;
    };

    const pay = (route, token, body) => call('/api/payments/' + route, {method: 'POST', token, body});
    const approve = (token, paymentId) => pay('approve', token, {paymentId});
    const complete = (token, paymentId, txid) => pay('complete', token, {paymentId, txid});

    // Approved and paid, ready to complete.
    const paid = async (token, id, name = 'ana', over = {}) => {
        fake.addPayment(id, 'uid-' + name, over);
        expect((await approve(token, id)).status).to.equal(200);
        return fake.pay(id);
    };

    const arenaCount = () => app.store.arenaCount;

    beforeEach(async () => {
        fake = await startFakePi();
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-pi-'));
        error = console.error;
        logged.length = 0;
        console.error = (...args) => logged.push(args.join(' '));
        app = await start();
    });

    afterEach(async () => {
        console.error = error;
        expect(logged.join()).to.not.include(FAKE_KEY).and.not.include('access-');
        await stop();
        await fake.close();
        fs.rmSync(dir, {recursive: true, force: true});
    });

    it('should issue a random session from /me and take the name from Pi', async () => {
        const token = await signIn('ana');
        expect(token).to.match(/^[\w-]{43}$/);
        expect(fake.calls[0]).to.include({method: 'GET', path: '/v2/me', authorization: 'Bearer access-ana'});
        expect((await call('/api/session', {token})).body).to.eql({username: 'ana'});
        expect(displayName('<b>x y</b>', 25)).to.equal('bxyb');
        expect(displayName('  ', 25)).to.equal('Pioneer');
    });

    it('should refuse bad sign-ins and missing sessions', async () => {
        const session = (body) => call('/api/session', {method: 'POST', body});
        expect((await session({accessToken: 'unknown'})).status).to.equal(401);
        expect((await session({})).status).to.equal(400);
        expect((await session({accessToken: {}})).status).to.equal(400);
        expect((await session({accessToken: 'a\r\nb: c'})).status).to.equal(400);
        expect((await call('/api/session', {method: 'POST'})).status).to.equal(415);
        expect((await call('/api/session', {method: 'POST', raw: '{'})).status).to.equal(400);
        for (const route of ['/api/session', '/api/me/arenas']) {
            expect((await call(route)).status).to.equal(401);
            expect((await call(route, {token: 'x'.repeat(43)})).status).to.equal(401);
        }
        expect((await approve(undefined, 'p1')).status).to.equal(401);
    });

    it('should sign out', async () => {
        const token = await signIn('ana');
        expect((await call('/api/session', {method: 'DELETE', token})).status).to.equal(204);
        expect((await call('/api/session', {token})).status).to.equal(401);
    });

    it('should expire sessions', () => {
        let now = 0;
        const sessions = createSessions({ttlMs: 10, max: 2, now: () => now});
        const first = sessions.create({uid: 'a', username: 'a'});
        expect(sessions.get(first)).to.eql({uid: 'a', username: 'a'});
        sessions.create({uid: 'b', username: 'b'});
        sessions.create({uid: 'c', username: 'c'});
        expect(sessions.get(first)).to.equal(null);
        const last = sessions.create({uid: 'd', username: 'd'});
        now = 10;
        expect(sessions.get(last)).to.equal(null);
    });

    it('should create one arena for a correct payment, with the key sent to Pi only', async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        const done = await complete(token, 'p1', txid);
        expect(done.status).to.equal(200);
        expect(done.body.arena.name).to.equal('Test club');
        expect(done.body.arena.url).to.equal('/?arena=' + done.body.arena.id);
        expect(arenaCount()).to.equal(1);
        expect(app.store.getArena(done.body.arena.id)).to.not.have.property('expires');
        expect(fake.payments.get('p1').status.developer_completed).to.equal(true);
        const server = fake.calls.filter((entry) => entry.path !== '/v2/me');
        expect(server.map((entry) => entry.method + ' ' + entry.path)).to.include.members(
            ['GET /v2/payments/p1', 'POST /v2/payments/p1/approve', 'POST /v2/payments/p1/complete']);
        expect(server.every((entry) => entry.authorization === 'Key ' + FAKE_KEY)).to.equal(true);
        expect(JSON.parse(server[server.length - 1].body)).to.eql({txid});
        expect((await call('/api/me/arenas', {token})).body.arenas).to.have.length(1);
        expect((await call('/api/arenas/' + done.body.arena.id + '/leaderboard')).status).to.equal(200);
    });

    for (const [label, over, status] of [
        ['a wrong amount', {amount: 0.01}, 400],
        ['an amount sent as text', {amount: '1'}, 400],
        ['another user\'s payment', {user_uid: 'uid-bob'}, 403],
        ['a cancelled payment', {status: {cancelled: true}}, 409],
        ['a payment the user cancelled', {status: {user_cancelled: true}}, 409],
        ['another purpose', {metadata: {purpose: 'tip', arenaName: 'x'}}, 400],
        ['no metadata', {metadata: null}, 400],
        ['an app-to-user payment', {direction: 'app_to_user'}, 400],
        ['a bad arena name', {metadata: {purpose: 'create_arena', arenaName: '<script>'}}, 400],
        ['a different identifier', {identifier: 'p2'}, 502]
    ]) {
        it('should not approve ' + label, async () => {
            const token = await signIn('ana');
            fake.addPayment('p1', 'uid-ana', over);
            expect((await approve(token, 'p1')).status).to.equal(status);
            expect(fake.calls.some((entry) => entry.path.endsWith('/approve'))).to.equal(false);
        });
    }

    // The same checks again at completion, whatever happened before it.
    for (const [label, change, status] of [
        ['a changed amount', (p) => { p.amount = 0.25; }, 400],
        ['another user', (p) => { p.user_uid = 'uid-bob'; }, 403],
        ['a cancelled payment', (p) => { p.status.cancelled = true; }, 409],
        ['an unverified transaction', (p) => { p.transaction.verified = false; }, 400],
        ['an unverified status', (p) => { p.status.transaction_verified = false; }, 400],
        ['no developer approval', (p) => { p.status.developer_approved = false; }, 400],
        ['no transaction', (p) => { p.transaction = null; }, 400],
        ['a payment already completed elsewhere', (p) => { p.status.developer_completed = true; }, 409]
    ]) {
        it('should not complete with ' + label, async () => {
            const token = await signIn('ana');
            const txid = await paid(token, 'p1');
            change(fake.payments.get('p1'));
            expect((await complete(token, 'p1', txid)).status).to.equal(status);
            expect(arenaCount()).to.equal(0);
            expect(fake.calls.some((entry) => entry.path.endsWith('/complete'))).to.equal(false);
        });
    }

    it('should not complete with a txid that is not the payment\'s', async () => {
        const token = await signIn('ana');
        await paid(token, 'p1');
        expect((await complete(token, 'p1', 'made-up')).status).to.equal(400);
        expect(arenaCount()).to.equal(0);
    });

    it('should give a replay the same arena and nobody else anything', async () => {
        const ana = await signIn('ana');
        const bob = await signIn('bob');
        const txid = await paid(ana, 'p1');
        const first = await complete(ana, 'p1', txid);
        const again = await complete(ana, 'p1', txid);
        expect(again.body).to.eql(first.body);
        expect((await complete(bob, 'p1', txid)).status).to.equal(403);
        expect((await pay('incomplete', bob, {paymentId: 'p1'})).status).to.equal(403);
        expect((await approve(ana, 'p1')).status).to.equal(409);
        expect((await complete(ana, 'p1', 'other')).status).to.equal(400);
        expect(arenaCount()).to.equal(1);
        expect((await call('/api/me/arenas', {token: bob})).body.arenas).to.eql([]);
    });

    it('should create only one arena from simultaneous completions', async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        const results = await Promise.all(Array.from({length: 8}, () => complete(token, 'p1', txid)));
        expect(new Set(results.map((result) => result.body.arena.id)).size).to.equal(1);
        expect(arenaCount()).to.equal(1);
    });

    it('should remember used payments after a restart', async () => {
        const txid = await paid(await signIn('ana'), 'p1');
        const first = await complete(await signIn('ana'), 'p1', txid);
        await stop();
        app = await start();
        const token = await signIn('ana');
        expect((await complete(token, 'p1', txid)).body).to.eql(first.body);
        expect((await approve(token, 'p1')).status).to.equal(409);
        expect(arenaCount()).to.equal(1);
    });

    it('should finish later when Pi fails to confirm, without a second arena', async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        fake.fail.add('complete');
        expect((await complete(token, 'p1', txid)).status).to.equal(502);
        expect((await call('/api/me/arenas', {token})).body.arenas).to.eql([]);
        fake.fail.clear();
        expect((await complete(token, 'p1', txid)).status).to.equal(200);
        expect(arenaCount()).to.equal(1);
    });

    const mine = async (token) => (await call('/api/me/arenas', {token})).body;
    const completions = () => fake.calls.filter((entry) => entry.path.endsWith('/complete')).length;
    const restart = async (appConfig) => {
        await stop();
        app = await start(undefined, appConfig);
    };
    const capped = (max) => ({...testConfig, limits: {...testConfig.limits, maxPrivateArenas: max}});

    // Pi records /complete, but neither its answer nor the follow-up read arrives.
    const loseCompletion = async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        fake.lose.add('complete');
        const finishing = complete(token, 'p1', txid);
        // The GET before /complete has to work, so reads fail only from then on.
        while (completions() === 0) await new Promise((resolve) => setTimeout(resolve, 1));
        fake.fail.add('get');
        expect((await finishing).status).to.equal(502);
        fake.lose.clear();
        fake.fail.clear();
    };

    for (const refuseRepeat of [false, true]) {
        it('should recover a lost completion when the host signs in again' +
            (refuseRepeat ? ', even if Pi refuses a repeat' : ''), async () => {
            fake.rules.refuseRepeat = refuseRepeat;
            await loseCompletion();
            expect(fake.payments.get('p1').status.developer_completed).to.equal(true);
            await restart();
            const token = await signIn('ana');
            const list = await mine(token);
            expect(list.arenas.map((arena) => arena.name)).to.eql(['Test club']);
            expect(list.pending).to.eql([]);
            expect(app.store.getPayment('p1').completed).to.equal(true);
            expect(arenaCount()).to.equal(1);
            const sent = completions();
            expect(await mine(token)).to.eql(list);
            expect(completions()).to.equal(sent);
        });
    }

    it('should show an unconfirmed arena as pending, without its link, to its owner only', async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        fake.fail.add('complete');
        await complete(token, 'p1', txid);
        expect(await mine(token)).to.eql({arenas: [], pending: [{name: 'Test club'}]});
        expect(await mine(await signIn('bob'))).to.eql({arenas: [], pending: []});
        fake.fail.add('get');
        expect((await mine(token)).arenas).to.eql([]);
        fake.fail.clear();
        expect((await mine(token)).arenas).to.have.length(1);
        expect(arenaCount()).to.equal(1);
    });

    for (const [label, change] of [
        ['now reports as cancelled', (p) => { p.status.cancelled = true; }],
        ['now gives to someone else', (p) => { p.user_uid = 'uid-bob'; }],
        ['now gives another amount', (p) => { p.amount = 0.1; }]
    ]) {
        it('should not grant a pending arena that Pi ' + label, async () => {
            const token = await signIn('ana');
            const txid = await paid(token, 'p1');
            fake.fail.add('complete');
            await complete(token, 'p1', txid);
            fake.fail.clear();
            change(fake.payments.get('p1'));
            const sent = completions();
            expect((await mine(token)).arenas).to.eql([]);
            expect(completions()).to.equal(sent);
        });
    }

    it('should give one arena when lists and completions arrive together', async () => {
        const token = await signIn('ana');
        const txid = await paid(token, 'p1');
        fake.fail.add('complete');
        await complete(token, 'p1', txid);
        fake.fail.clear();
        const sent = completions();
        await Promise.all([mine(token), complete(token, 'p1', txid), mine(token),
            pay('incomplete', token, {paymentId: 'p1'})]);
        expect(arenaCount()).to.equal(1);
        expect((await mine(token)).arenas).to.have.length(1);
        expect(completions()).to.equal(sent + 1);
    });

    it('should hold one place per user, and bound the payments they can start', async () => {
        await restart(capped(3));
        const mallory = await signIn('mallory');
        for (let i = 0; i < 5; i++) {
            fake.addPayment('m' + i, 'uid-mallory');
            expect((await approve(mallory, 'm' + i)).status).to.equal(200);
            // Asking again for the same payment uses up nothing.
            expect((await approve(mallory, 'm' + i)).status).to.equal(200);
            fake.payments.get('m' + i).status.user_cancelled = true;
        }
        fake.addPayment('m5', 'uid-mallory');
        const sent = fake.calls.filter((entry) => entry.path.endsWith('/approve')).length;
        expect((await approve(mallory, 'm5')).status).to.equal(429);
        expect(fake.calls.filter((entry) => entry.path.endsWith('/approve'))).to.have.length(sent);
        const statuses = [];
        for (const name of ['ana', 'bob', 'carl']) {
            fake.addPayment('p-' + name, 'uid-' + name);
            statuses.push((await approve(await signIn(name), 'p-' + name)).status);
        }
        expect(statuses).to.eql([200, 200, 503]);
    });

    it('should free a place only when Pi confirms the cancellation', async () => {
        await restart(capped(1));
        const ana = await signIn('ana');
        const bob = await signIn('bob');
        fake.addPayment('p1', 'uid-ana');
        fake.addPayment('p2', 'uid-bob');
        await approve(ana, 'p1');
        const hint = async (token) => (await pay('cancelled', token, {paymentId: 'p1'})).body;
        expect(await hint(ana)).to.eql({released: false});
        expect((await approve(bob, 'p2')).status).to.equal(503);
        fake.payments.get('p1').status.user_cancelled = true;
        expect(await hint(bob)).to.eql({released: false});
        expect(await hint(ana)).to.eql({released: true});
        expect((await approve(bob, 'p2')).status).to.equal(200);
    });

    it('should hold no place when Pi refuses the approval', async () => {
        await restart(capped(1));
        fake.addPayment('p1', 'uid-ana');
        fake.addPayment('p2', 'uid-bob');
        fake.fail.add('approve');
        expect((await approve(await signIn('ana'), 'p1')).status).to.equal(502);
        fake.fail.clear();
        expect((await approve(await signIn('bob'), 'p2')).status).to.equal(200);
    });

    it('should still honour a replaced payment that gets paid', async () => {
        const token = await signIn('ana');
        fake.addPayment('p1', 'uid-ana');
        fake.addPayment('p2', 'uid-ana');
        await approve(token, 'p1');
        await approve(token, 'p2');
        expect((await complete(token, 'p1', fake.pay('p1'))).status).to.equal(200);
        expect(arenaCount()).to.equal(1);
    });

    it('should finish an incomplete payment using Pi\'s txid', async () => {
        const token = await signIn('ana');
        await paid(token, 'p1');
        const result = await pay('incomplete', token, {paymentId: 'p1'});
        expect(result.body.status).to.equal('completed');
        expect((await pay('incomplete', token, {paymentId: 'p1'})).body).to.eql(result.body);
        fake.addPayment('p2', 'uid-ana');
        expect((await pay('incomplete', token, {paymentId: 'p2'})).body).to.eql({status: 'unpaid'});
        expect(arenaCount()).to.equal(1);
    });

    it('should refuse bad ids without asking Pi', async () => {
        const token = await signIn('ana');
        const before = fake.calls.length;
        for (const paymentId of [undefined, 5, '../me', 'a/b', 'x'.repeat(101), {}]) {
            expect((await approve(token, paymentId)).status).to.equal(400);
        }
        expect((await complete(token, 'p1', ['tx'])).status).to.equal(400);
        expect(fake.calls.length).to.equal(before);
    });

    it('should refuse before payment when no more arenas fit', async () => {
        await stop();
        app = await start(undefined, {...testConfig, limits: {...testConfig.limits, maxPrivateArenas: 1}});
        const token = await signIn('ana');
        fake.addPayment('p1', 'uid-ana');
        fake.addPayment('p2', 'uid-ana');
        expect((await approve(token, 'p1')).status).to.equal(200);
        expect((await approve(token, 'p2')).status).to.equal(503);
        expect(fake.payments.get('p2').status.developer_approved).to.equal(false);
    });

    it('should limit sign-in attempts per address', async () => {
        await stop();
        app = await start(undefined, {...testConfig, signInBurst: 2});
        const attempt = () => call('/api/session', {method: 'POST', body: {accessToken: 'nope'}});
        expect([(await attempt()).status, (await attempt()).status, (await attempt()).status])
            .to.eql([401, 401, 429]);
    });

    it('should disable sign-in and hosting without a key', async () => {
        await stop();
        app = await start(piSetup({}, quiet));
        expect((await call('/api/config')).body).to.eql({mode: 'off', sandbox: true, fee: 0.5});
        expect((await call('/api/session', {method: 'POST', body: {accessToken: 'a'}})).status).to.equal(503);
        expect((await approve('x'.repeat(43), 'p1')).status).to.equal(503);
        expect((await call('/api/dev/payments', {method: 'POST', body: {}})).status).to.equal(404);
    });

    it('should run the same flow in mock mode', async () => {
        await stop();
        app = await start(piSetup({DEV_MOCK_PI: 'true'}, quiet));
        expect((await call('/api/config')).body.mode).to.equal('mock');
        const token = (await call('/api/session', {method: 'POST', body: {accessToken: 'mock:Dev'}})).body.token;
        const data = {amount: 0.5, memo: 'm', metadata: {purpose: 'create_arena', arenaName: 'Mock club'}};
        const {paymentId, txid} = (await call('/api/dev/payments', {method: 'POST', token, body: data})).body;
        expect((await complete(token, paymentId, txid)).status).to.equal(400);
        expect((await approve(token, paymentId)).status).to.equal(200);
        expect((await complete(token, paymentId, txid)).body.arena.name).to.equal('Mock club');
        expect(fake.calls).to.eql([]);
    });

    it('should never use the mock in production', () => {
        for (const NODE_ENV of ['production', 'Production', 'PRODUCTION', 'production ', ' production']) {
            expect(piSetup({DEV_MOCK_PI: 'true', NODE_ENV}, quiet).mode).to.equal('off');
            expect(piSetup({DEV_MOCK_PI: 'true', NODE_ENV, PI_API_KEY: FAKE_KEY}, quiet).mode).to.equal('pi');
        }
        expect(piSetup({DEV_MOCK_PI: '1'}, quiet).mode).to.equal('off');
        const lines = [];
        piSetup({PI_API_KEY: FAKE_KEY, PI_SANDBOX: 'false'}, (line) => lines.push(line));
        expect(lines.join()).to.not.include(FAKE_KEY);
    });

    it('should allow framing by Pi only and serve the privacy page', async () => {
        const page = await call('/privacy');
        expect(page.status).to.equal(200);
        expect(page.body).to.include('Huy Tran').and.not.match(/https?:\/\//);
        expect(page.headers.get('content-security-policy'))
            .to.equal('frame-ancestors \'self\' https://*.pinet.com https://*.minepi.com');
        expect(page.headers.get('x-frame-options')).to.equal(null);
    });
});

describe('signed-in players and removal', () => {
    let store;
    let manager;
    const kicks = [];
    const guard = {
        requireJoin: () => () => {},
        allowJoin: () => true,
        canReceive: () => true,
        handlerFailed: (event, err) => { throw err; },
        kick(socket, reason) {
            kicks.push(reason);
            socket.connected = false;
            socket.send('disconnect');
        }
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-id-'));

    const join = (name, user) => {
        const socket = new EventEmitter();
        socket.id = 'id-' + name;
        socket.connected = true;
        socket.data = {user};
        socket.emit = () => {};
        socket.send = (event, data) => EventEmitter.prototype.emit.call(socket, event, data);
        manager.get('public').addPlayer(socket);
        socket.send('respawn');
        socket.send('gotit', {name});
        return socket;
    };
    const humans = () => manager.get('public').map.players.data.filter((player) => !player.isBot);

    beforeEach(() => {
        kicks.length = 0;
        store = new Store(path.join(dir, 'store.json'), config.leaderboard);
        manager = new ArenaManager({config: {...config, bots: {...config.bots, count: 0}}, guard, store});
    });
    afterEach(() => manager.get('public').stop());
    after(() => fs.rmSync(dir, {recursive: true, force: true}));

    it('should name a signed-in player from the session and keep guests apart', () => {
        join('Imposter', {uid: 'secret-uid', username: 'ana.pi'});
        join('ana', undefined);
        expect(humans().map((player) => [player.name, player.signedIn]))
            .to.eql([['ana.pi', true], ['ana', undefined]]);
        expect(JSON.stringify(humans())).to.not.include('secret-uid');
        manager.get('public').recordScores();
        const entries = store.top('public', 10);
        expect(entries.map((entry) => [entry.name, entry.signedIn])).to.have.deep.members(
            [['ana.pi', true], ['ana', undefined]]);
        expect(JSON.stringify(entries)).to.not.include('secret-uid');
    });

    it('should remove silent and motionless players with plain reasons', () => {
        const idle = join('idle');
        const arena = manager.get('public');
        arena.steering.get(idle.id).at -= config.maxIdleMs + 1;
        arena.tickGame();
        const silent = join('silent');
        humans()[0].lastHeartbeat -= config.maxHeartbeatInterval + 1;
        arena.tickGame();
        expect(silent.connected).to.equal(false);
        expect(kicks).to.eql(['You did not steer for a while, so your place was freed.',
            'The game stopped hearing from your device. This happens when you switch to another app or tab.']);
    });

    it('should count changed steering as activity, not a repeated one', () => {
        const socket = join('ana');
        const arena = manager.get('public');
        socket.send('0', {x: 5, y: 5});
        arena.steering.get(socket.id).at = 0;
        socket.send('0', {x: 5, y: 5});
        expect(arena.steering.get(socket.id).at).to.equal(0);
        socket.send('0', {x: 6, y: 5});
        expect(arena.steering.get(socket.id).at).to.be.above(0);
    });
});

describe('proxy setting', () => {
    it('should stop a production start that does not say how it is reached', () => {
        expect(proxyProblem({NODE_ENV: 'production'})).to.include('TRUST_PROXY');
        expect(proxyProblem({NODE_ENV: 'Production', TRUST_PROXY: '1'})).to.be.a('string');
        expect(proxyProblem({NODE_ENV: 'production', TRUST_PROXY: 'true'})).to.equal(null);
        expect(proxyProblem({NODE_ENV: 'production', TRUST_PROXY: 'false'})).to.equal(null);
        expect(proxyProblem({})).to.equal(null);
    });

    it('should warn once, without the address, when a proxy seems to be ignored', () => {
        const lines = [];
        const warn = createProxyWarning(false, (line) => lines.push(line));
        warn({});
        warn({'x-forwarded-for': '203.0.113.9'});
        warn({'x-forwarded-for': '203.0.113.9'});
        expect(lines).to.have.length(1);
        expect(lines[0]).to.not.include('203.0.113.9');
    });
});
