'use strict';

// Process-wide protection against clients that connect, send or fail to read
// too much. It knows nothing about game worlds, so every arena can share one.

// Allows `burst` messages at once and `perSecond` on average.
const createBucket = (perSecond, burst, now = Date.now) => {
    let tokens = burst;
    let last = now();
    return () => {
        const time = now();
        tokens = Math.min(burst, tokens + (time - last) * perSecond / 1000);
        last = time;
        if (tokens < 1) return false;
        tokens -= 1;
        return true;
    };
};

// Judges one connection's outgoing backlog:
// 'ok', 'congested' (send it no more world updates) or 'dead' (drop it).
const judgeBacklog = (state, queued, bufferedBytes, limits, time) => {
    if (queued > limits.maxQueueLength || bufferedBytes > limits.maxBufferedBytes) return 'dead';
    if (queued < limits.congestedQueueLength) {
        state.congestedSince = null;
        return 'ok';
    }
    if (!state.congestedSince) state.congestedSince = time;
    return time - state.congestedSince >= limits.stallTimeoutMs ? 'dead' : 'congested';
};

const SWEEP_MS = 250;
// Time a refused client gets to receive its message before the TCP socket is destroyed.
const GRACE_MS = 1000;

const createGuard = (io, limits) => {
    const states = new WeakMap(); // engine connection -> state
    const counts = { full: 0, rateLimited: 0, slow: 0, noJoin: 0, handlerErrors: 0 };

    const kill = (conn, ws) => {
        conn.close(true);
        // Without this the websocket keeps its unsent data for another 30 s.
        if (ws) ws.terminate();
    };

    // Closes a client's whole connection, not only its namespace.
    // With a reason the client is told first; without one it is cut at once.
    const drop = (conn, reason) => {
        const state = states.get(conn);
        if (!state || state.dropped) return;
        state.dropped = true;
        // Taken now: closing the connection forgets the transport.
        const ws = conn.transport.socket;
        const sockets = [...io.of('/').sockets.values()].filter((socket) => socket.conn === conn);
        for (const socket of sockets) {
            if (reason) socket.emit('kick', reason);
            socket.disconnect();
        }
        if (!reason) {
            kill(conn, ws);
            return;
        }
        conn.close();
        setTimeout(() => kill(conn, ws), GRACE_MS).unref();
    };

    const rateLimit = (conn) => {
        counts.rateLimited++;
        drop(conn, 'Too many messages.');
    };

    io.engine.on('connection', (conn) => {
        const state = {
            dropped: false,
            congestedSince: null,
            allowMessage: createBucket(limits.messagesPerSecond, limits.messageBurst),
            allowJoin: createBucket(limits.joinsPerSecond, limits.joinBurst)
        };
        states.set(conn, state);

        // Backstop for connections that never reach the game's own cap.
        if (io.engine.clientsCount > limits.maxConnections * 2) {
            counts.full++;
            drop(conn);
            return;
        }

        // Counted below socket.io, so unknown namespaces, unknown events and
        // pings all use the same budget.
        const onInbound = () => {
            if (!state.dropped && !state.allowMessage()) rateLimit(conn);
        };
        conn.on('packet', onInbound);
        const ws = conn.transport.socket;
        if (ws) {
            ws.on('ping', onInbound);
            ws.on('pong', onInbound);
        }
    });

    // Runs on a timer, never while a game loop is walking its player list.
    const sweep = setInterval(() => {
        const time = Date.now();
        for (const conn of Object.values(io.engine.clients)) {
            const state = states.get(conn);
            if (!state || state.dropped) continue;
            const ws = conn.transport.socket;
            const verdict = judgeBacklog(state, conn.writeBuffer.length, ws ? ws.bufferedAmount : 0, limits, time);
            if (verdict === 'dead') {
                counts.slow++;
                drop(conn);
            }
        }
    }, SWEEP_MS);
    sweep.unref();

    // One line at most per interval, and only when something was refused.
    let reported = JSON.stringify(counts);
    setInterval(() => {
        const current = JSON.stringify(counts);
        if (current === reported) return;
        reported = current;
        console.log('[INFO] Refused, dropped or failed so far: ' + current + ', open connections: ' + io.engine.clientsCount);
    }, limits.logIntervalMs).unref();

    return {
        // Call for every new namespace socket. False means it was turned away.
        admit(socket) {
            if (io.of('/').sockets.size <= limits.maxConnections) return true;
            counts.full++;
            drop(socket.conn, 'Server is full, try again later.');
            return false;
        },
        // Drops a socket that has not joined in time. Returns the "joined" callback.
        requireJoin(socket) {
            const timer = setTimeout(() => {
                counts.noJoin++;
                drop(socket.conn, 'Joining took too long.');
            }, limits.joinTimeoutMs);
            socket.once('disconnect', () => clearTimeout(timer));
            return () => clearTimeout(timer);
        },
        // Separate, much smaller budget for join requests.
        allowJoin(socket) {
            const state = states.get(socket.conn);
            if (state && state.allowJoin()) return true;
            rateLimit(socket.conn);
            return false;
        },
        refuseFullWorld(socket, reason) {
            counts.full++;
            drop(socket.conn, reason);
        },
        // False while the client is not keeping up; skip its world update.
        canReceive(socket) {
            return socket.conn.writeBuffer.length < limits.congestedQueueLength;
        },
        kick(socket, reason) {
            drop(socket.conn, reason);
        },
        // A client can repeat a failing message, so only the first is printed.
        handlerFailed(event, err) {
            if (counts.handlerErrors++ === 0) {
                console.error('[ERROR] Handler failed for event ' + event, err);
            }
        }
    };
};

module.exports = {
    createBucket,
    judgeBacklog,
    createGuard
};
