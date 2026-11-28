'use strict';

// A pretend Pi Platform API for tests. It answers only on this machine.

const http = require('http');

// Obviously not real.
const FAKE_KEY = 'fake-test-key-not-a-secret';

const startFakePi = () => new Promise((resolve) => {
    const users = new Map(); // access token -> {uid, username}
    const payments = new Map();
    const calls = []; // {method, path, authorization, body}
    const fail = new Set(); // actions ('get', 'approve', 'complete') to answer with 500
    const lose = new Set(); // actions that take effect but whose answer never arrives
    const rules = {refuseRepeat: false}; // true: a second /complete is an error

    const server = http.createServer((req, res) => {
        let text = '';
        req.on('data', (chunk) => { text += chunk; });
        req.on('end', () => {
            const authorization = req.headers.authorization || '';
            calls.push({method: req.method, path: req.url, authorization, body: text});
            const send = (status, body) => {
                res.writeHead(status, {'Content-Type': 'application/json'});
                res.end(JSON.stringify(body));
            };
            if (req.url === '/v2/me') {
                const user = users.get(authorization.replace(/^Bearer /, ''));
                return user ? send(200, user) : send(401, {error: 'unauthorized'});
            }
            if (authorization !== 'Key ' + FAKE_KEY) return send(401, {error: 'bad key'});
            const match = /^\/v2\/payments\/([\w-]+)(?:\/(approve|complete))?$/.exec(req.url);
            const payment = match && payments.get(match[1]);
            if (!payment) return send(404, {error: 'not found'});
            const action = match[2];
            if (fail.has(action || 'get')) return send(500, {error: 'down'});
            if (!action) return send(200, payment);
            if (action === 'approve') payment.status.developer_approved = true;
            else if (rules.refuseRepeat && payment.status.developer_completed) return send(400, {error: 'already'});
            else payment.status.developer_completed = true;
            if (lose.has(action)) return req.socket.destroy();
            return send(200, payment);
        });
    });

    // A payment as Pi would report it. `over` replaces fields; `status` is merged.
    const addPayment = (id, uid, over = {}) => {
        const {status, ...rest} = over;
        const payment = {
            identifier: id,
            user_uid: uid,
            amount: 0.5,
            memo: 'test',
            metadata: {purpose: 'create_arena', arenaName: 'Test club'},
            direction: 'user_to_app',
            status: {developer_approved: false, transaction_verified: false, developer_completed: false,
                cancelled: false, user_cancelled: false, ...status},
            transaction: null,
            ...rest
        };
        payments.set(id, payment);
        return payment;
    };

    // What happens on the chain after approval.
    const pay = (id, txid = 'tx-' + id, verified = true) => {
        const payment = payments.get(id);
        payment.transaction = {txid, verified};
        payment.status.transaction_verified = verified;
        return txid;
    };

    server.listen(0, '127.0.0.1', () => resolve({
        url: 'http://127.0.0.1:' + server.address().port,
        users,
        payments,
        calls,
        fail,
        lose,
        rules,
        addPayment,
        pay,
        close: () => new Promise((done) => {
            server.closeAllConnections();
            server.close(done);
        })
    }));
});

module.exports = {
    startFakePi,
    FAKE_KEY
};
