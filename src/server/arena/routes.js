'use strict';

const express = require('express');
const {isArenaId} = require('./arena-manager');

const addRoutes = (app, arenas, config, devRoutes) => {
    app.get('/api/arenas/:id/leaderboard', (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!isArenaId(req.params.id)) {
            res.status(400).json({error: 'Invalid arena id.'});
            return;
        }
        const arena = arenas.describe(req.params.id);
        if (!arena) {
            res.status(404).json({error: 'Arena not found.'});
            return;
        }
        const week = arenas.store.currentWeek();
        res.json({arena, week, entries: arenas.store.top(arena.id, config.leaderboard.shown, week)});
    });

    // A shortcut around the paid flow for development and the check scripts.
    // Not registered at all unless devRoutesAllowed.
    if (devRoutes) {
        app.post('/api/dev/arenas', express.json({limit: '1kb'}), (req, res) => {
            // Also stops other web sites: this content type needs a CORS preflight.
            if (!req.is('application/json')) {
                res.status(415).json({error: 'Send application/json.'});
                return;
            }
            if (!req.body || typeof req.body.name !== 'string') {
                res.status(400).json({error: 'A name is required.'});
                return;
            }
            const created = arenas.createPrivate(req.body.name, {expires: true});
            if (created.error) {
                res.status(created.unsaved ? 503 : 400).json({error: created.error});
                return;
            }
            res.status(201).json({...created, url: '/?arena=' + created.id});
        });
    }

    // Without this Express answers bad requests with a stack trace.
    app.use((err, req, res, next) => {
        if (res.headersSent) {
            next(err);
            return;
        }
        res.status(err.status || 500).json({error: 'Bad request.'});
    });
};

module.exports = {
    addRoutes
};
