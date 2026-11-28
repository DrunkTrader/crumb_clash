'use strict';

// Headers and pages.

const path = require('path');
const express = require('express');

const securityHeaders = (req, res, next) => {
    // Pi Browser and the sandbox show apps in a frame. No X-Frame-Options.
    res.set('Content-Security-Policy', 'frame-ancestors \'self\' https://*.pinet.com https://*.minepi.com');
    res.set('X-Content-Type-Options', 'nosniff');
    // An arena link is its password: other sites get the origin at most.
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
};

const addPages = (app, clientDir) => {
    app.use(securityHeaders);
    app.get('/privacy', (req, res) => res.sendFile(path.join(clientDir, 'privacy.html')));
    app.use(express.static(clientDir));
};

module.exports = {
    addPages
};
