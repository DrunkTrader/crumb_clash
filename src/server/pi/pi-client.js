'use strict';

// The few Pi Platform API calls the server makes. The base URL is injectable so
// that tests can stand in a fake. Tokens and the API key are never logged and
// never appear in an error message.

const DEFAULT_BASE = 'https://api.minepi.com';
// Payment ids and txids go into URLs and files, so their shape is fixed.
const PI_ID = /^[A-Za-z0-9_-]{1,100}$/;

class PiError extends Error {
    constructor(status) {
        super('Pi API request failed (' + (status || 'no answer') + ')');
        this.status = status;
    }
}

const createPiClient = ({baseUrl = DEFAULT_BASE, apiKey = '', timeoutMs = 10000} = {}) => {
    const base = baseUrl.replace(/\/+$/, '');

    const request = async (method, path, authorization, body) => {
        let status;
        try {
            const headers = {Authorization: authorization};
            if (body) headers['Content-Type'] = 'application/json';
            const response = await fetch(base + path, {
                method,
                headers,
                body: body && JSON.stringify(body),
                // A redirect must not carry the key anywhere else.
                redirect: 'error',
                signal: AbortSignal.timeout(timeoutMs)
            });
            status = response.status;
            if (response.ok) return await response.json();
        } catch (err) {
            // The original error is dropped: it may repeat request headers.
        }
        throw new PiError(status);
    };

    const paymentPath = (id) => {
        if (!PI_ID.test(id)) throw new PiError(400);
        return '/v2/payments/' + id;
    };
    const asServer = () => 'Key ' + apiKey;

    return {
        me: async (accessToken) => request('GET', '/v2/me', 'Bearer ' + accessToken),
        // This path is an assumption, not yet checked against the Platform API reference.
        getPayment: async (id) => request('GET', paymentPath(id), asServer()),
        approve: async (id) => request('POST', paymentPath(id) + '/approve', asServer()),
        complete: async (id, txid) => request('POST', paymentPath(id) + '/complete', asServer(), {txid})
    };
};

module.exports = {
    createPiClient,
    PiError,
    PI_ID,
    DEFAULT_BASE
};
