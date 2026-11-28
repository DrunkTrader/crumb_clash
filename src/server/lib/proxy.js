'use strict';

// Behind a reverse proxy every client has the proxy's address, so the
// per-address limits would apply to all players together.

// Why the server must not start, or null.
const proxyProblem = (env) => {
    if (String(env.NODE_ENV || '').trim().toLowerCase() !== 'production') return null;
    if (env.TRUST_PROXY === 'true' || env.TRUST_PROXY === 'false') return null;
    return 'TRUST_PROXY must be set in production. Use TRUST_PROXY=true behind one reverse proxy that ' +
        'appends to X-Forwarded-For, or TRUST_PROXY=false if players connect to this server directly.';
};

// Warns once when requests look proxied but the header is being ignored.
const createProxyWarning = (trustProxy, log = console.log) => {
    let warned = trustProxy;
    return (headers) => {
        if (warned || headers['x-forwarded-for'] === undefined) return;
        warned = true;
        log('[WARN] Requests carry X-Forwarded-For but TRUST_PROXY is not true. Behind a reverse proxy ' +
            'all players then share one per-address limit. See README.');
    };
};

module.exports = {
    proxyProblem,
    createProxyWarning
};
