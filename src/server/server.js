/*jslint bitwise: true, node: true */
'use strict';

const path = require('path');
const express = require('express');
const app = express();
const http = require('http').Server(app);
// Client messages are tiny; refuse anything bigger before it is parsed.
// Websocket only: a long-polling client's unread replies cannot be bounded.
const io = require('socket.io')(http, {
    maxHttpBufferSize: 1024,
    transports: ['websocket'],
    connectTimeout: require('../../config').limits.joinTimeoutMs
});

const config = require('../../config');
const limits = require('./lib/limits');
const {Store} = require('./arena/store');
const {ArenaManager, PUBLIC_ID} = require('./arena/arena-manager');
const {addRoutes} = require('./arena/routes');
const {piSetup, devRoutesAllowed} = require('./pi/setup');
const {addPiRoutes} = require('./pi/routes');
const {addPages} = require('./web');
const {proxyProblem, createProxyWarning} = require('./lib/proxy');
const {clientAddress} = require('./lib/address');

// Refuse to run with a setting that would silently limit everyone together.
const problem = proxyProblem(process.env);
if (problem) {
    console.error('[ERROR] ' + problem);
    process.exit(1);
}
const warnProxy = createProxyWarning(config.trustProxy);

const guard = limits.createGuard(io, config.limits);
const store = new Store(config.dataFile, config.leaderboard);
const arenas = new ArenaManager({config, guard, store});

app.disable('x-powered-by');
app.use((req, res, next) => {
    warnProxy(req.headers);
    next();
});
addPages(app, path.join(__dirname, '..', 'client'));
// Before addRoutes, whose error handler comes last.
const sessions = addPiRoutes(app, {config, setup: piSetup(process.env), store, arenas});
addRoutes(app, arenas, config, devRoutesAllowed(process.env));

io.on('connection', function (socket) {
    if (socket.handshake.query.type !== 'player') {
        socket.disconnect(true);
        return;
    }
    if (!guard.admit(socket)) return;
    warnProxy(socket.handshake.headers);
    // Signed-in players send their session token here, never in the address.
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (token !== undefined) {
        socket.data.user = sessions.get(token);
        if (!socket.data.user) {
            guard.kick(socket, 'Your Pi sign-in has expired. Sign in again, or play as a guest.');
            return;
        }
    }
    // Kept off the player object, which is sent to other players.
    socket.data.address = clientAddress(socket.handshake, config.trustProxy);
    const requested = socket.handshake.query.arena;
    const arena = arenas.get(requested === undefined ? PUBLIC_ID : requested);
    if (!arena) {
        guard.kick(socket, 'Arena not found.');
        return;
    }
    arena.addPlayer(socket);
});

const save = () => {
    arenas.touchOpen();
    store.flush();
};
setInterval(save, config.saveIntervalMs);
// Save what is pending when asked to stop. (A forced kill loses at most one interval.)
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
        save();
        process.exit(0);
    });
}

// Don't touch, IP configurations.
var ipaddress = process.env.OPENSHIFT_NODEJS_IP || process.env.IP || config.host;
var serverport = process.env.OPENSHIFT_NODEJS_PORT || process.env.PORT || config.port;
http.listen(serverport, ipaddress, () => console.log('[DEBUG] Listening on ' + ipaddress + ':' + serverport));
