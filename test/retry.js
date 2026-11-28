const expect = require('chai').expect;
const {createRetry, DELAYS_MS, STABLE_MS} = require('../src/client/js/retry');

describe('client retry.js', () => {
    const setup = () => {
        const log = [];
        const timers = [];
        const retry = createRetry({
            connect: () => log.push('connect'),
            waiting: (n) => log.push('wait' + n),
            gaveUp: () => log.push('gaveUp')
        }, (fn, ms) => {
            const timer = {fn, ms};
            timers.push(timer);
            return timer;
        }, (timer) => { if (timer) timer.fn = () => {}; });
        return {log, timers, retry};
    };

    it('should back off, then give up', () => {
        const {log, timers, retry} = setup();
        DELAYS_MS.forEach((delay) => {
            retry.lost();
            const timer = timers[timers.length - 1];
            expect(timer.ms).to.be.within(delay, delay * 1.3);
            timer.fn();
        });
        retry.lost();
        expect(log[log.length - 1]).to.equal('gaveUp');
        expect(log.filter((entry) => entry === 'connect')).to.have.length(DELAYS_MS.length);
    });

    it('should give the attempts back only after a stable connection', () => {
        const {log, timers, retry} = setup();
        retry.lost();
        retry.connected();
        retry.lost();
        expect(log).to.eql(['wait1', 'wait2']);
        retry.connected();
        const stable = timers[timers.length - 1];
        expect(stable.ms).to.equal(STABLE_MS);
        stable.fn();
        retry.lost();
        expect(log[log.length - 1]).to.equal('wait1');
    });

    it('should not connect after reset', () => {
        const {log, timers, retry} = setup();
        retry.lost();
        retry.reset();
        timers[0].fn();
        expect(log).to.eql(['wait1']);
    });
});
