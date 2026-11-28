'use strict';

// Signed-in players, in memory only: a restart signs everybody out.

const {randomBytes} = require('crypto');

const createSessions = ({ttlMs = 12 * 60 * 60 * 1000, max = 10000, now = Date.now} = {}) => {
    const sessions = new Map(); // token -> {uid, username, expires}

    const sweep = () => {
        for (const [token, {expires}] of sessions) {
            if (expires <= now()) sessions.delete(token);
        }
    };
    setInterval(sweep, 10 * 60 * 1000).unref();

    return {
        create({uid, username}) {
            if (sessions.size >= max) sweep();
            // Still full: the oldest one has to sign in again.
            if (sessions.size >= max) sessions.delete(sessions.keys().next().value);
            const token = randomBytes(32).toString('base64url');
            sessions.set(token, {uid, username, expires: now() + ttlMs});
            return token;
        },
        get(token) {
            const session = typeof token === 'string' ? sessions.get(token) : undefined;
            if (!session || session.expires <= now()) return null;
            return {uid: session.uid, username: session.username};
        },
        remove(token) {
            sessions.delete(token);
        }
    };
};

module.exports = {
    createSessions
};
