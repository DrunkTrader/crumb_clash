'use strict';

// Sign-in and host fee over HTTP. The session token travels in the Authorization
// header only, so there are no cookies and nothing to forge from another site.

const express = require('express');
const {createSessions} = require('./sessions');
const {createPayments, ApiError} = require('./payments');
const {createBucket} = require('../lib/limits');
const {clientAddress} = require('../lib/address');

const MAX_TRACKED_ADDRESSES = 5000;

// Each of these requests can cause a call to Pi, so one address gets a budget.
const perAddress = (perSecond, burst, trustProxy) => {
    const buckets = new Map();
    return (req, res, next) => {
        const address = clientAddress({address: req.socket.remoteAddress, headers: req.headers}, trustProxy);
        let bucket = buckets.get(address);
        if (!bucket) {
            if (buckets.size >= MAX_TRACKED_ADDRESSES) buckets.delete(buckets.keys().next().value);
            bucket = createBucket(perSecond, burst);
            buckets.set(address, bucket);
        }
        if (bucket()) next();
        else res.status(429).json({error: 'Too many requests, wait a moment.'});
    };
};

const requireJson = (req, res, next) => {
    if (req.is('application/json') && req.body && typeof req.body === 'object') next();
    else res.status(415).json({error: 'Send application/json.'});
};

const bearer = (req) => {
    const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.get('authorization') || '');
    return match ? match[1] : null;
};

// The name shown in the game, from what Pi says the username is.
const displayName = (username, maxLength) =>
    String(username).replace(/[^\w.-]/g, '').slice(0, maxLength) || 'Pioneer';

const addPiRoutes = (app, {config, setup, store, arenas, sessions = createSessions()}) => {
    const {mode, client, sandbox} = setup;
    const fee = config.arenaFee;
    const payments = client && createPayments({pi: client, store, arenas, fee});
    const json = express.json({limit: '8kb'});
    const signInBudget = perAddress(0.2, config.signInBurst, config.trustProxy);
    const paymentBudget = perAddress(1, 30, config.trustProxy);
    const listBudget = perAddress(1, 30, config.trustProxy);

    const handle = (work) => (req, res) => {
        res.set('Cache-Control', 'no-store');
        Promise.resolve().then(() => work(req, res)).catch((err) => {
            if (err instanceof ApiError) {
                res.status(err.status).json({error: err.message});
                return;
            }
            console.error('[ERROR] Request failed: ' + err.message);
            res.status(500).json({error: 'Something went wrong on the server.'});
        });
    };

    const enabled = () => {
        if (!client) throw new ApiError(503, 'Pi sign-in and hosting are not set up on this server.');
    };

    const signedIn = (req) => {
        enabled();
        const user = sessions.get(bearer(req));
        if (!user) throw new ApiError(401, 'Your Pi sign-in has expired. Sign in again.');
        return user;
    };

    // What the page needs to know. Never anything secret.
    app.get('/api/config', handle((req, res) => {
        res.json({mode, sandbox, fee});
    }));

    app.post('/api/session', signInBudget, json, requireJson, handle(async (req, res) => {
        enabled();
        const {accessToken} = req.body;
        if (typeof accessToken !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(accessToken)) {
            throw new ApiError(400, 'An access token is required.');
        }
        let me;
        try {
            me = await client.me(accessToken);
        } catch (err) {
            if (err.status === 401 || err.status === 403) throw new ApiError(401, 'Pi did not accept this sign-in.');
            console.error('[ERROR] ' + err.message);
            throw new ApiError(502, 'Could not reach Pi to check your sign-in. Try again.');
        }
        if (!me || typeof me.uid !== 'string' || !me.uid || typeof me.username !== 'string') {
            throw new ApiError(502, 'Pi sent an unexpected answer.');
        }
        const username = displayName(me.username, config.maxNameLength);
        res.status(201).json({token: sessions.create({uid: me.uid, username}), username});
    }));

    app.get('/api/session', handle((req, res) => {
        res.json({username: signedIn(req).username});
    }));

    app.delete('/api/session', handle((req, res) => {
        sessions.remove(bearer(req));
        res.status(204).end();
    }));

    // So a host who lost the link can find it again. Unfinished payments are first
    // checked with Pi; those still unconfirmed show no id, which would open the arena.
    app.get('/api/me/arenas', listBudget, handle(async (req, res) => {
        const user = signedIn(req);
        await payments.reconcile(user);
        res.json({
            arenas: store.ownedArenas(user.uid).map(({id, name}) => ({id, name, url: '/?arena=' + id})),
            pending: store.unfinishedPayments(user.uid)
                .map(({arenaId}) => ({name: arenas.describe(arenaId).name}))
        });
    }));

    const paymentRoute = (name, work) => {
        app.post('/api/payments/' + name, paymentBudget, json, requireJson, handle(async (req, res) => {
            const user = signedIn(req);
            res.json(await work(user, req.body));
        }));
    };
    paymentRoute('approve', (user, body) => payments.approve(user, body.paymentId));
    paymentRoute('complete', (user, body) => payments.complete(user, body.paymentId, body.txid));
    paymentRoute('incomplete', (user, body) => payments.incomplete(user, body.paymentId));
    paymentRoute('cancelled', (user, body) => payments.cancelled(user, body.paymentId));

    if (mode === 'mock') {
        app.post('/api/dev/payments', paymentBudget, json, requireJson, handle((req, res) => {
            const user = signedIn(req);
            res.status(201).json(client.createPayment(user.uid, req.body));
        }));
    }

    return sessions;
};

module.exports = {
    addPiRoutes,
    displayName
};
