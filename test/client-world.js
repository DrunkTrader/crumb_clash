const expect = require('chai').expect;
const {BIOMES, biomeFor} = require('../src/client/js/biome');
const {createFacing} = require('../src/client/js/facing');
const {halves} = require('../src/client/js/pixel');
const {badgeSpace, chooseSpot, layoutLabel, ownSpot, shorten} = require('../src/client/js/label-layout');
const {SIZE, logoRects} = require('../src/client/js/logo');

describe('client biome.js', () => {
    it('should give an arena id the same ground every time', () => {
        expect(biomeFor('abcDEF123_-x')).to.equal(biomeFor('abcDEF123_-x'));
        expect(biomeFor(null)).to.equal(biomeFor('public'));
    });

    it('should use all four grounds over many ids', () => {
        const used = new Set(Array.from({length: 100}, (_, i) => biomeFor('arena' + i)));
        expect([...used].sort()).to.eql([...BIOMES].sort());
    });
});

describe('client facing.js', () => {
    it('should turn towards the way a player moves and keep it when still', () => {
        const facing = createFacing();
        for (let x = 0; x <= 100; x += 5) facing.update([{id: 'a', x, y: 0}]);
        const {dx, dy} = facing.of('a');
        expect(dx).to.be.above(0.9);
        expect(dy).to.equal(0);
        facing.update([{id: 'a', x: 100, y: 0}]);
        expect(facing.of('a').dx).to.equal(dx);
    });

    it('should ignore a jump', () => {
        const facing = createFacing();
        facing.update([{id: 'a', x: 0, y: 0}]);
        facing.update([{id: 'a', x: 900, y: 900}]);
        expect(facing.of('a').dx).to.equal(0);
    });
});

describe('client pixel.js', () => {
    it('should keep a stepped circle round and inside its radius', () => {
        for (const radius of [2, 8, 23, 140]) {
            const table = halves(radius);
            expect(table).to.have.length(radius * 2);
            table.forEach((half, i) => {
                expect(half).to.be.within(0, radius);
                expect(half).to.equal(table[table.length - 1 - i]);
                const y = i - radius + 0.5;
                expect(Math.abs(Math.hypot(half, y) - radius)).to.be.below(1.5);
            });
        }
    });
});

describe('client logo.js', () => {
    it('should keep every eye whole and the wordmark clear of the frame', () => {
        const rects = logoRects();
        // Eye whites are the only pure white; no other cell may be drawn over one.
        rects.forEach(([x, y, w, h, color], i) => {
            if (color !== '#ffffff') return;
            for (const [left, top, wide, high, over] of rects.slice(i + 1)) {
                if (over === '#1d2226' || over === '#ffffff') continue;
                expect(left < x + w && left + wide > x && top < y + h && top + high > y).to.equal(false);
            }
        });
        const lowest = Math.max(...rects.filter((r) => r[4] === '#ffd266').map((r) => r[1] + r[3]));
        // The frame is 8 units; the outline and shadow under ARENA are another 8.
        expect(SIZE - 8 - (lowest + 8)).to.be.at.least(12);
    });
});

describe('client label-layout.js', () => {
    const measure = (text, size) => text.length * size * 0.6;
    const open = {left: -5000, top: -5000, right: 5000, bottom: 5000};
    // Where face.js puts the lower edge of a face, looking up, ahead or down.
    const chinOf = (r, dy) => r < 15 ? 0 : Math.round(r * (0.02 + 0.1 * dy));

    it('should keep a label off the face and inside the cell, or outside the cell', () => {
        let insideCount = 0;
        for (let r = 24; r <= 900; r += 3) {
            for (const dy of [-1, 0, 1]) {
                for (const name of ['', 'Mango', 'W'.repeat(25)]) {
                    for (const mass of ['', '12345']) {
                        if (!name && !mass) continue;
                        const cell = {x: 0, y: 0, r, chin: chinOf(r, dy), signedIn: Boolean(name)};
                        const out = layoutLabel({}, cell, name, mass, open, measure, 390);
                        if (!out.inside) {
                            expect(out.top).to.be.at.least(r);
                            expect(out.width).to.be.at.most(Math.max(375, measure(mass, out.massSize)));
                            continue;
                        }
                        insideCount++;
                        if (out.name) {
                            expect(measure(out.name, out.size) + badgeSpace(out.size)).to.be.at.most(390 * 0.6 + 0.01);
                        }
                        expect(out.top).to.be.above(cell.chin);
                        const bottom = out.top + out.height;
                        const last = bottom - (mass ? out.massSize : out.size) * 0.15;
                        const width = mass ? measure(mass, out.massSize) : out.width;
                        expect(Math.hypot(Math.abs(out.x) + width / 2, last)).to.be.below(r);
                        expect(bottom).to.be.below(r);
                    }
                }
            }
        }
        expect(insideCount).to.be.above(1000);
    });

    it('should keep a label on the arena side of a wall', () => {
        const edges = {left: 0, top: 0, right: 3000, bottom: 3000};
        for (const r of [24, 60, 120]) {
            const cell = {x: 10, y: 2995, r, chin: 2995 - r / 3, signedIn: false};
            const out = layoutLabel({}, cell, 'Mango', '130', edges, measure, 390);
            expect(out.x - out.width / 2).to.be.at.least(0);
            expect(out.top + out.height).to.be.at.most(3000);
        }
    });

    const far = {left: -5000, top: -5000, right: 5000, bottom: 5000};
    const spot = (circles, index, layout, placed = []) => {
        const box = {};
        return chooseSpot(box, layout, circles, index, placed, placed.length, far) ? box : null;
    };
    const under = () => ({inside: false, x: 0, top: 23, width: 60, height: 16});

    it('should hide the label of a cell a bigger one covers', () => {
        const circles = [{x: 0, y: 0, r: 20}, {x: 10, y: 0, r: 80}];
        expect(spot(circles, 0, under())).to.equal(null);
        // Only the label is under the bigger cell.
        expect(spot([circles[0], {x: 0, y: 90, r: 60}], 0, {inside: true, x: 0, top: 25, width: 40, height: 12}))
            .to.equal(null);
    });

    it('should not lay a label over one already shown', () => {
        const circles = [{x: 0, y: 0, r: 20}];
        const first = spot(circles, 0, under());
        const second = spot(circles, 0, under(), [first]);
        expect(second.bottom).to.be.at.most(-20);
        expect(spot(circles, 0, under(), [first, second])).to.equal(null);
    });

    it('should move or hide a label rather than put it on another cell', () => {
        const own = {x: 0, y: 0, r: 20};
        const below = {x: 0, y: 40, r: 12};
        const above = {x: 0, y: -40, r: 12};
        expect(spot([below, own], 1, under()).bottom).to.be.at.most(-20);
        expect(spot([above, below, own], 2, under())).to.equal(null);
    });

    it('should always place the own name on screen and off every face', () => {
        let seed = 7;
        const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        const view = {left: 0, top: 0, right: 360, bottom: 640};
        const faceOf = ({x, y, r}) => ({left: x - r * 0.45, right: x + r * 0.45, top: y - r * 0.55, bottom: y + r * 0.45});
        for (const count of [6, 8, 12]) {
            for (let round = 0; round < 30; round++) {
                const own = {x: 180, y: 320, r: 20};
                const cells = [own];
                while (cells.length < count) {
                    cells.push({x: 110 + random() * 140, y: 250 + random() * 140, r: 16 + random() * 40});
                }
                const faces = cells.map(faceOf);
                const label = {inside: false, x: own.x, top: own.y + own.r + 3, width: 90, height: 12};
                const box = {};
                ownSpot(box, label, own, faces, view);
                expect(box.left).to.be.at.least(0);
                expect(box.right).to.be.at.most(360);
                expect(box.top).to.be.at.least(0);
                expect(box.bottom).to.be.at.most(640);
                for (const face of faces) {
                    expect(box.left < face.right && box.right > face.left &&
                        box.top < face.bottom && box.bottom > face.top).to.equal(false);
                }
            }
        }
    });

    it('should leave the own name where it was while that stays clear', () => {
        const view = {left: 0, top: 0, right: 360, bottom: 640};
        const own = {x: 180, y: 320, r: 20};
        const below = {left: 150, top: 340, right: 210, bottom: 360};
        const last = {};
        const place = (faces) => {
            const box = {};
            ownSpot(box, {inside: false, x: own.x, top: 343, width: 60, height: 12}, own, faces, view, last);
            return box;
        };
        const first = place([below]);
        expect(first.bottom).to.be.at.most(own.y - own.r);
        expect(place([])).to.deep.equal(first);
    });

    it('should shorten a long name with an ellipsis', () => {
        const cut = shorten('abcdefghij', 10, 36, measure);
        expect(cut).to.equal('abcde…');
    });
});
