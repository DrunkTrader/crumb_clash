const expect = require('chai').expect;
const limits = require('../src/server/lib/limits');
const {Player} = require('../src/server/map/player');
const config = require('../config');

const playerWithCells = (count, mass = 100) => {
    const player = new Player('p');
    player.init({ x: 100, y: 100 }, mass);
    while (player.cells.length < count) {
        player.splitCell(0, 2, 1e-9);
    }
    player.cells.forEach((cell) => cell.setMass(mass));
    return player;
};

describe('limits.js', () => {
    it('createBucket should allow a burst, then only the steady rate', () => {
        let time = 0;
        const take = limits.createBucket(2, 3, () => time);
        expect([take(), take(), take(), take()]).to.eql([true, true, true, false]);
        time = 500;
        expect([take(), take()]).to.eql([true, false]);
        time = 60000;
        expect([take(), take(), take(), take()]).to.eql([true, true, true, false]);
    });

    it('createBucket should never trip on a 360 Hz client', () => {
        let time = 0;
        const take = limits.createBucket(config.limits.messagesPerSecond, config.limits.messageBurst, () => time);
        for (let i = 0; i < 360 * 60; i++) {
            time = i * 1000 / 360;
            expect(take()).to.equal(true);
        }
    });

    it('judgeBacklog should give a congested client time, then call it dead', () => {
        const state = {};
        const judge = (queued, bytes, time) => limits.judgeBacklog(state, queued, bytes, config.limits, time);
        expect(judge(0, 0, 0)).to.equal('ok');
        expect(judge(4, 0, 1000)).to.equal('congested');
        expect(judge(0, 0, 2000)).to.equal('ok');
        expect(judge(4, 0, 3000)).to.equal('congested');
        expect(judge(4, 0, 3000 + config.limits.stallTimeoutMs)).to.equal('dead');
        expect(judge(config.limits.maxQueueLength + 1, 0, 0)).to.equal('dead');
        expect(judge(0, config.limits.maxBufferedBytes + 1, 0)).to.equal('dead');
    });
});

describe('player split limit', () => {
    const max = config.limitSplit;

    for (const [start, end] of [[1, 2], [8, 16], [9, 16], [15, 16], [16, 16]]) {
        it(`userSplit should take ${start} cells to ${end}`, () => {
            const player = playerWithCells(start);
            player.userSplit(max, config.defaultPlayerMass);
            expect(player.cells.length).to.equal(end);
        });
    }

    it('virusSplit should stop at the limit and keep masses positive', () => {
        const player = playerWithCells(15);
        player.virusSplit([0, 1, 2], max, config.defaultPlayerMass);
        expect(player.cells.length).to.equal(16);
        expect(player.cells.every((cell) => cell.mass > 0)).to.equal(true);
    });
});
