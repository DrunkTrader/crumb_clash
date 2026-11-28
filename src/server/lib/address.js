'use strict';

// The address a connection counts against in the per-address limits. It is kept
// in memory only: never log it, save it or send it to a client.

const {isIP} = require('net');

// One IPv6 user normally has a whole /64, so that is what gets counted.
const prefix64 = (address) => {
    const [head, tail] = address.split('%')[0].toLowerCase().split('::');
    const groups = head ? head.split(':') : [];
    if (tail !== undefined) {
        const rest = tail ? tail.split(':') : [];
        // A dotted IPv4 ending stands for two groups.
        const width = rest.length + (tail.includes('.') ? 1 : 0);
        while (groups.length + width < 8) groups.push('0');
        groups.push(...rest);
    }
    return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':') + '::/64';
};

const normalize = (address) => {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return mapped[1];
    return isIP(address) === 6 ? prefix64(address) : address;
};

// X-Forwarded-For is read only with trustProxy, which expects exactly one proxy
// that appends to it: the last entry is the proxy's, the rest is the client's say.
const clientAddress = (handshake, trustProxy) => {
    if (trustProxy) {
        const forwarded = String(handshake.headers['x-forwarded-for'] || '').split(',').pop().trim();
        if (isIP(forwarded)) return normalize(forwarded);
    }
    return normalize(handshake.address || '');
};

module.exports = {
    clientAddress
};
