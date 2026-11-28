'use strict';

// The host fee. A payment is judged only by what Pi says about it, never by what
// the browser says, and each payment makes at most one arena.

const {PI_ID} = require('./pi-client');
const {parseArenaName} = require('../arena/arena-manager');
const {createBucket} = require('../lib/limits');

const PURPOSE = 'create_arena';
// How long an approved, unfinished payment keeps its arena place. One per user.
const RESERVATION_MS = 15 * 60 * 1000;
// Unfinished arena records checked against Pi in one go, newest first.
const RECONCILE_LIMIT = 5;
// New payments one user may have approved at once; they come back over RESERVATION_MS.
const APPROVALS_PER_USER = 5;
const MAX_TRACKED_USERS = 10000;

class ApiError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const checkId = (value, label) => {
    if (typeof value !== 'string' || !PI_ID.test(value)) throw new ApiError(400, 'Invalid ' + label + '.');
};

const createPayments = ({pi, store, arenas, fee, now = Date.now}) => {
    const locks = new Map(); // payment id -> last queued work
    const reserved = new Map(); // payment id -> {uid, expires}

    // One step at a time per payment, so that two requests cannot both create.
    const locked = (id, work) => {
        const next = (locks.get(id) || Promise.resolve()).catch(() => {}).then(work);
        locks.set(id, next);
        const release = () => {
            if (locks.get(id) === next) locks.delete(id);
        };
        next.then(release, release);
        return next;
    };

    const fromPi = async (call) => {
        try {
            return await call();
        } catch (err) {
            console.error('[ERROR] ' + err.message);
            throw new ApiError(502, 'Pi did not answer properly. Try again in a moment.');
        }
    };

    // Reads the payment and refuses everything that is not this user's fee.
    const fetchOwn = async (user, paymentId, amount) => {
        const payment = await fromPi(() => pi.getPayment(paymentId));
        if (!payment || payment.identifier !== paymentId || !payment.status) {
            throw new ApiError(502, 'Pi sent an unexpected answer.');
        }
        if (payment.user_uid !== user.uid) throw new ApiError(403, 'This payment belongs to someone else.');
        if (payment.direction !== 'user_to_app' || !payment.metadata || payment.metadata.purpose !== PURPOSE) {
            throw new ApiError(400, 'This payment is not for creating an arena.');
        }
        if (payment.amount !== amount) throw new ApiError(400, 'This payment has the wrong amount.');
        if (payment.status.cancelled || payment.status.user_cancelled) {
            throw new ApiError(409, 'This payment was cancelled.');
        }
        return payment;
    };

    const ownRecord = (user, paymentId) => {
        const record = store.getPayment(paymentId);
        if (record && record.uid !== user.uid) throw new ApiError(403, 'This payment belongs to someone else.');
        return record;
    };

    const arenaOf = (record) => {
        const arena = arenas.describe(record.arenaId);
        return {id: arena.id, name: arena.name, url: '/?arena=' + arena.id};
    };

    const approvals = new Map(); // uid -> bucket
    const mayApprove = (uid) => {
        let bucket = approvals.get(uid);
        if (!bucket) {
            if (approvals.size >= MAX_TRACKED_USERS) approvals.delete(approvals.keys().next().value);
            bucket = createBucket(APPROVALS_PER_USER * 1000 / RESERVATION_MS, APPROVALS_PER_USER, now);
            approvals.set(uid, bucket);
        }
        return bucket();
    };

    // Is there room for one more arena, counting those being paid for? A user holds
    // one place at most, so nobody can fill the server with payments never made.
    // A replaced or expired payment that is paid anyway still gets its arena.
    const reserve = (uid, paymentId, unapproved) => {
        for (const [id, held] of reserved) {
            if (held.expires <= now()) reserved.delete(id);
        }
        if (!reserved.has(paymentId) && !arenas.hasRoom(reserved.size)) {
            throw new ApiError(503, 'No more arenas can be created. You have not been charged.');
        }
        // Only a payment about to be approved for the first time counts.
        if (!reserved.has(paymentId) && unapproved && !mayApprove(uid)) {
            throw new ApiError(429, 'Too many payments started. Wait a few minutes. You have not been charged.');
        }
        for (const [id, held] of reserved) {
            if (held.uid === uid) reserved.delete(id);
        }
        reserved.set(paymentId, {uid, expires: now() + RESERVATION_MS});
    };

    // The browser says a payment was cancelled. Pi has to agree.
    const cancelled = async (user, paymentId) => {
        const held = reserved.get(paymentId);
        if (!held || held.uid !== user.uid) return {released: false};
        const payment = await fromPi(() => pi.getPayment(paymentId));
        const status = payment && payment.status;
        if (!status || !(status.cancelled || status.user_cancelled)) return {released: false};
        reserved.delete(paymentId);
        return {released: true};
    };

    const approve = async (user, paymentId) => {
        if (ownRecord(user, paymentId)) throw new ApiError(409, 'This payment was already used.');
        const payment = await fetchOwn(user, paymentId, fee);
        if (!parseArenaName(payment.metadata.arenaName)) {
            throw new ApiError(400, 'The arena name in this payment is not allowed.');
        }
        if (payment.status.developer_completed) throw new ApiError(409, 'This payment was already used.');
        reserve(user.uid, paymentId, !payment.status.developer_approved);
        if (!payment.status.developer_approved) {
            try {
                await fromPi(() => pi.approve(paymentId));
            } catch (err) {
                reserved.delete(paymentId);
                throw err;
            }
        }
        return {ok: true};
    };

    // Tells Pi we are done. A retry after a lost answer finds it already completed.
    const finish = async (record) => {
        try {
            await pi.complete(record.id, record.txid);
        } catch (err) {
            const payment = await fromPi(() => pi.getPayment(record.id));
            if (!payment || !payment.status || !payment.status.developer_completed) {
                console.error('[ERROR] ' + err.message);
                throw new ApiError(502, 'Pi did not confirm the payment. Try again, you will not pay twice.');
            }
        }
        store.completePayment(record.id);
    };

    const complete = async (user, paymentId, txid) => {
        let record = ownRecord(user, paymentId);
        if (record && record.txid !== txid) throw new ApiError(400, 'Wrong transaction for this payment.');
        if (record && record.completed) return {arena: arenaOf(record)};
        if (!record) {
            const payment = await fetchOwn(user, paymentId, fee);
            const {status, transaction} = payment;
            // Completed at Pi but unknown here: never make a second arena from it.
            if (status.developer_completed) throw new ApiError(409, 'This payment was already used.');
            if (!status.developer_approved || !status.transaction_verified || !transaction ||
                transaction.verified !== true || transaction.txid !== txid) {
                throw new ApiError(400, 'The transaction is not verified.');
            }
            // Saved before Pi is told, so money is never taken without a record.
            const saved = arenas.createPaid(parseArenaName(payment.metadata.arenaName) || 'Private arena', {
                id: paymentId, uid: user.uid, txid, amount: payment.amount
            });
            if (saved.error) throw new ApiError(503, saved.error);
            reserved.delete(paymentId);
            record = store.getPayment(paymentId);
        } else {
            await fetchOwn(user, paymentId, record.amount);
        }
        await finish(record);
        return {arena: arenaOf(record)};
    };

    // A payment the SDK reports as unfinished. Its txid comes from Pi, not the browser.
    const incomplete = async (user, paymentId) => {
        const record = ownRecord(user, paymentId);
        let txid = record && record.txid;
        if (!record) {
            const payment = await fetchOwn(user, paymentId, fee);
            if (!payment.transaction || !payment.transaction.txid) return {status: 'unpaid'};
            txid = payment.transaction.txid;
        }
        const {arena} = await complete(user, paymentId, txid);
        return {status: 'completed', arena};
    };

    // A host whose answers were lost: Pi no longer reports such a payment as
    // unfinished, so the saved records are checked here. Only Pi's word completes one.
    const reconcile = async (user) => {
        const waiting = store.unfinishedPayments(user.uid).slice(-RECONCILE_LIMIT);
        await Promise.all(waiting.map(({id, txid}) =>
            locked(id, () => complete(user, id, txid)).catch((err) => {
                // Stays pending and is tried again next time.
                if (!(err instanceof ApiError)) console.error('[ERROR] ' + err.message);
            })));
    };

    return {
        reconcile,
        cancelled: async (user, paymentId) => {
            checkId(paymentId, 'payment id');
            return locked(paymentId, () => cancelled(user, paymentId));
        },
        approve: async (user, paymentId) => {
            checkId(paymentId, 'payment id');
            return locked(paymentId, () => approve(user, paymentId));
        },
        complete: async (user, paymentId, txid) => {
            checkId(paymentId, 'payment id');
            checkId(txid, 'transaction id');
            return locked(paymentId, () => complete(user, paymentId, txid));
        },
        incomplete: async (user, paymentId) => {
            checkId(paymentId, 'payment id');
            return locked(paymentId, () => incomplete(user, paymentId));
        }
    };
};

module.exports = {
    createPayments,
    ApiError,
    PURPOSE
};
