// Pi sign-in and the host fee, as the page sees them. The server decides who the
// player is and whether a payment counts; this only passes messages along.
// In mock mode (development) no Pi code is loaded at all.

const api = require('./api');
const overlay = require('./overlay');

const SDK_URL = 'https://sdk.minepi.com/pi-sdk.js';
const SDK_TIMEOUT_MS = 30000;
const STORAGE_KEY = 'crumbclash.session';
const NOT_IN_PI = 'Pi did not answer. Sign-in works inside Pi Browser. You can still play as a guest.';

const state = { config: null, token: null, username: null };
const listeners = [];
let sdkPromise = null;
// True once Pi.authenticate has run on this page, which payments need.
let sdkSignedIn = false;
let unfinished = [];
let onRecovered = () => {};

const changed = () => listeners.forEach((listener) => listener(state));

// Session storage can be blocked inside frames; signing in still works then.
const storage = {
    read() {
        try {
            return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY));
        } catch (err) {
            return null;
        }
    },
    write(value) {
        try {
            if (value) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
            else window.sessionStorage.removeItem(STORAGE_KEY);
        } catch (err) {
            // kept in memory only
        }
    }
};

const setSession = (token, username) => {
    state.token = token;
    state.username = username;
    storage.write(token && { token, username });
    changed();
};

const withTimeout = (promise, ms, message) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then((value) => {
        clearTimeout(timer);
        resolve(value);
    }, (err) => {
        clearTimeout(timer);
        reject(err);
    });
});

const loadSdk = () => {
    if (!sdkPromise) {
        sdkPromise = withTimeout(new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = SDK_URL;
            script.onload = () => {
                try {
                    window.Pi.init({ version: '2.0', sandbox: state.config.sandbox });
                    resolve(window.Pi);
                } catch (err) {
                    reject(err);
                }
            };
            script.onerror = () => reject(new Error('Could not load the Pi SDK. Check your connection.'));
            document.head.appendChild(script);
        }), SDK_TIMEOUT_MS, NOT_IN_PI);
        // A failed load may be tried again.
        sdkPromise.catch(() => { sdkPromise = null; });
    }
    return sdkPromise;
};

// Payments the SDK says were left unfinished, handed to the server once signed in.
// Resolves with {arena} if one of them became an arena, else null.
const recover = async () => {
    const waiting = unfinished;
    unfinished = [];
    let finished = null;
    for (const paymentId of waiting) {
        try {
            const result = await api('/api/payments/incomplete',
                { method: 'POST', token: state.token, body: { paymentId } });
            if (result.status === 'completed') finished = { arena: result.arena };
            onRecovered(result, null);
        } catch (err) {
            onRecovered(null, err);
        }
    }
    return finished;
};

const foundIncomplete = (payment) => {
    if (!payment || !payment.identifier) return;
    unfinished.push(payment.identifier);
    if (state.token) recover();
};

const accessToken = async () => {
    if (state.config.mode === 'mock') {
        return 'mock:Tester' + Math.floor(1000 + Math.random() * 9000);
    }
    const Pi = await loadSdk();
    let result;
    try {
        result = await withTimeout(Promise.resolve(Pi.authenticate(['username', 'payments'], foundIncomplete)),
            SDK_TIMEOUT_MS, NOT_IN_PI);
    } catch (err) {
        throw new Error(err && err.message ? err.message : 'Pi sign-in was not completed.');
    }
    sdkSignedIn = true;
    return result.accessToken;
};

const signIn = async () => {
    // Cleared first, so unfinished payments wait for the new session.
    state.token = null;
    try {
        const token = await accessToken();
        const session = await api('/api/session', { method: 'POST', body: { accessToken: token } });
        setSession(session.token, session.username);
    } catch (err) {
        setSession(null, null);
        throw err;
    }
    return recover();
};

// Forgets the session here, as after the server said it expired.
const forget = () => {
    sdkSignedIn = false;
    setSession(null, null);
};

const signOut = () => {
    api('/api/session', { method: 'DELETE', token: state.token }).catch(() => {});
    forget();
};

const load = async () => {
    state.config = await api('/api/config');
    const saved = storage.read();
    if (saved && saved.token && state.config.mode !== 'off') {
        try {
            const { username } = await api('/api/session', { token: saved.token });
            setSession(saved.token, username);
            return;
        } catch (err) {
            storage.write(null);
        }
    }
    changed();
};

// The mock wallet: one question instead of a payment.
const mockWallet = (amount) => new Promise((resolve) => {
    const answer = (paid) => { overlay.hide(); resolve(paid); };
    overlay.show('Pretend payment', 'Pretend to pay ' + amount + ' Pi? No money exists here.', [
        ['Pay (pretend)', () => answer(true)],
        ['Cancel', () => answer(false)]
    ], { art: 'coin', tag: 'DEV MODE', escape: () => answer(false) });
});

const cancelled = () => new Error('Payment cancelled. You were not charged.');

const approve = (paymentId) =>
    api('/api/payments/approve', { method: 'POST', token: state.token, body: { paymentId } });

const complete = (paymentId, txid) =>
    api('/api/payments/complete', { method: 'POST', token: state.token, body: { paymentId, txid } });

// Runs one payment. `onStep` gets progress text. Resolves with {arena}. An error
// after paying carries `retry`, which finishes the same payment.
const payForArena = async (arenaName, onStep) => {
    const amount = state.config.fee;
    const data = {
        amount,
        memo: 'Crumb Clash: private arena',
        metadata: { purpose: 'create_arena', arenaName }
    };
    const finish = async (paymentId, txid) => {
        onStep('Payment sent. Creating your arena...');
        try {
            return await complete(paymentId, txid);
        } catch (err) {
            err.retry = () => finish(paymentId, txid);
            throw err;
        }
    };

    if (state.config.mode === 'mock') {
        const payment = await api('/api/dev/payments', { method: 'POST', token: state.token, body: data });
        if (!await mockWallet(amount)) throw cancelled();
        onStep('Approving the payment...');
        await approve(payment.paymentId);
        return finish(payment.paymentId, payment.txid);
    }

    if (!sdkSignedIn) {
        // Signing in may finish an earlier payment. Then there is nothing to pay.
        const earlier = await signIn();
        if (earlier) return earlier;
    }
    const Pi = await loadSdk();
    onStep('Waiting for your Pi wallet...');
    return new Promise((resolve, reject) => {
        Pi.createPayment(data, {
            onReadyForServerApproval: (paymentId) => {
                onStep('Approving the payment...');
                approve(paymentId).catch(reject);
            },
            onReadyForServerCompletion: (paymentId, txid) => {
                finish(paymentId, txid).then(resolve, reject);
            },
            onCancel: (paymentId) => {
                // Frees the place held for it, once Pi confirms.
                api('/api/payments/cancelled', { method: 'POST', token: state.token, body: { paymentId } })
                    .catch(() => {});
                reject(cancelled());
            },
            onError: (err) => reject(new Error('Pi could not make the payment' +
                (err && err.message ? ': ' + err.message : '.')))
        });
    });
};

module.exports = {
    state,
    load,
    signIn,
    signOut,
    forget,
    payForArena,
    onChange: (listener) => listeners.push(listener),
    onRecovered: (handler) => { onRecovered = handler; }
};
