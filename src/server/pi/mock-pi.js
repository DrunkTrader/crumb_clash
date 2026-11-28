'use strict';

// Stands in for the Pi Platform in development, with the same methods as
// pi-client.js, so the server's own checks run unchanged. No money exists here.
// Only setup.js may choose it, and never in production.

const {randomBytes} = require('crypto');
const {PiError} = require('./pi-client');

const MAX_PAYMENTS = 500;

const createMockPi = () => {
    const payments = new Map();

    const find = (id) => {
        const payment = payments.get(id);
        if (!payment) throw new PiError(404);
        return payment;
    };
    const copy = (payment) => JSON.parse(JSON.stringify(payment));

    return {
        // A mock access token is 'mock:<username>'.
        async me(accessToken) {
            const match = /^mock:(\w{1,25})$/.exec(accessToken);
            if (!match) throw new PiError(401);
            return {uid: 'mock-' + match[1].toLowerCase(), username: match[1]};
        },
        // What Pi.createPayment and the wallet would do.
        createPayment(uid, {amount, memo, metadata}) {
            const identifier = 'mockpay-' + randomBytes(9).toString('base64url');
            const txid = 'mocktx-' + randomBytes(9).toString('base64url');
            if (payments.size >= MAX_PAYMENTS) payments.delete(payments.keys().next().value);
            payments.set(identifier, {
                identifier, user_uid: uid, amount, memo, metadata, txid,
                direction: 'user_to_app',
                status: {developer_approved: false, transaction_verified: false, developer_completed: false,
                    cancelled: false, user_cancelled: false},
                transaction: null
            });
            return {paymentId: identifier, txid};
        },
        async getPayment(id) {
            return copy(find(id));
        },
        // The mock user pays as soon as the payment is approved.
        async approve(id) {
            const payment = find(id);
            payment.status.developer_approved = true;
            payment.status.transaction_verified = true;
            payment.transaction = {txid: payment.txid, verified: true};
            return copy(payment);
        },
        async complete(id) {
            const payment = find(id);
            payment.status.developer_completed = true;
            return copy(payment);
        }
    };
};

module.exports = {
    createMockPi
};
