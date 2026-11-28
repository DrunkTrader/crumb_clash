// Decides when to try again after the connection drops. No DOM, no socket.

const DELAYS_MS = [1000, 2000, 4000, 8000, 8000];
// A connection must last this long before the attempts are given back.
const STABLE_MS = 5000;

const createRetry = ({ connect, waiting, gaveUp }, setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (timer) => clearTimeout(timer)) => {
    let used = 0;
    let retryTimer = null;
    let stableTimer = null;

    const clear = () => {
        clearTimer(retryTimer);
        clearTimer(stableTimer);
    };

    return {
        // The connection failed or dropped.
        lost() {
            clear();
            if (used >= DELAYS_MS.length) {
                gaveUp();
                return;
            }
            // Jitter, so that clients dropped together do not return together.
            const delay = DELAYS_MS[used] * (1 + Math.random() * 0.3);
            used++;
            waiting(used, DELAYS_MS.length);
            retryTimer = setTimer(connect, delay);
        },
        connected() {
            clearTimer(stableTimer);
            stableTimer = setTimer(() => { used = 0; }, STABLE_MS);
        },
        reset() {
            clear();
            used = 0;
        }
    };
};

module.exports = {
    createRetry,
    DELAYS_MS,
    STABLE_MS
};
