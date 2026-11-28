const expect = require('chai').expect;
const validate = require('../src/server/lib/validate');
const config = require('../config');

const hostile = [undefined, null, 0, 1, '', 'x', true, [], [1, 2], {}, () => {}];
const badNumbers = [undefined, null, NaN, Infinity, -Infinity, '100', {}, []];
const fallback = { screenWidth: 800, screenHeight: 600 };

describe('validate.js', () => {
    describe('parseScreen', () => {
        it('should cap huge and tiny sizes', () => {
            expect(validate.parseScreen({ screenWidth: 1e308, screenHeight: 99999 }, config.screen, fallback))
                .to.eql({ screenWidth: 2560, screenHeight: 1600 });
            expect(validate.parseScreen({ screenWidth: -5, screenHeight: 0 }, config.screen, fallback))
                .to.eql({ screenWidth: 200, screenHeight: 200 });
        });

        it('should keep the fallback for anything that is not a finite number', () => {
            for (const bad of badNumbers) {
                expect(validate.parseScreen({ screenWidth: bad, screenHeight: bad }, config.screen, fallback))
                    .to.eql(fallback);
            }
            for (const bad of hostile) {
                expect(validate.parseScreen(bad, config.screen, fallback)).to.eql(fallback);
            }
        });
    });

    describe('parseTarget', () => {
        it('should reject unusable targets', () => {
            for (const bad of hostile) {
                expect(validate.parseTarget(bad, config.maxTarget)).to.equal(null);
            }
            for (const bad of badNumbers) {
                expect(validate.parseTarget({ x: bad, y: 1 }, config.maxTarget)).to.equal(null);
                expect(validate.parseTarget({ x: 1, y: bad }, config.maxTarget)).to.equal(null);
            }
        });

        it('should clamp arrow key values and drop extra fields', () => {
            expect(validate.parseTarget({ x: -Number.MAX_VALUE, y: Number.MAX_VALUE, z: 1 }, config.maxTarget))
                .to.eql({ x: -config.maxTarget, y: config.maxTarget });
            expect(validate.parseTarget({ x: 12.5, y: -3 }, config.maxTarget)).to.eql({ x: 12.5, y: -3 });
        });
    });

    describe('parseJoin', () => {
        it('should reject missing or invalid names', () => {
            for (const bad of hostile) {
                expect(validate.parseJoin(bad, config)).to.equal(null);
            }
            for (const name of [undefined, null, 5, {}, ['a'], 'a b', '<b>', 'a'.repeat(26)]) {
                expect(validate.parseJoin({ name }, config)).to.equal(null);
            }
        });

        it('should return only name and capped screen size', () => {
            const join = validate.parseJoin(
                { name: 'hank', screenWidth: 1e9, massTotal: 1e9, cells: [], id: 'x' }, config);
            expect(join).to.eql({ name: 'hank', screenWidth: 2560, screenHeight: 720 });
        });
    });
});
