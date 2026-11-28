const expect = require('chai').expect;
const {biomeFor} = require('../src/client/js/biome');
const {crestFor, TINCTURES, WIDTH, HEIGHT} = require('../src/client/js/crest');
const {GLYPHS, supports, squares} = require('../src/client/js/lettering');
const {SIZE, logoRects} = require('../src/client/js/logo');

describe('client crest.js', () => {
    it('should give an arena id the same crest every time', () => {
        expect(crestFor('abcDEF123_-x')).to.eql(crestFor('abcDEF123_-x'));
        expect(crestFor(null)).to.eql(crestFor('public'));
    });

    it('should use the colours of the arena\'s own biome', () => {
        for (let i = 0; i < 80; i++) {
            const crest = crestFor('arena' + i);
            expect(crest.biome).to.equal(biomeFor('arena' + i));
            expect(TINCTURES[crest.biome]).to.deep.include(crest.colors);
            expect(crest.rows).to.have.length(HEIGHT);
            crest.rows.forEach((row) => expect(row).to.have.length(WIDTH));
        }
    });

    it('should tell most arenas apart', () => {
        const seen = new Set(Array.from({length: 200}, (_, i) => JSON.stringify(crestFor('arena' + i).rows)));
        expect(seen.size).to.be.above(150);
    });
});

describe('client lettering.js', () => {
    it('should have a glyph for every letter and digit', () => {
        expect(supports('abcdefghijklmnopqrstuvwxyz 0123456789 (.,!?-:\')')).to.equal(true);
        expect(supports('é')).to.equal(false);
        Object.values(GLYPHS).forEach((rows) => expect(rows).to.have.length(7));
    });

    it('should place each letter six columns after the last', () => {
        expect(Math.min(...squares(' L').map(([x]) => x))).to.equal(6);
    });
});

describe('client logo.js', () => {
    it('should stay inside its square', () => {
        for (const [x, y, w, h] of logoRects()) {
            expect(x).to.be.at.least(0);
            expect(y).to.be.at.least(0);
            expect(x + w).to.be.at.most(SIZE);
            expect(y + h).to.be.at.most(SIZE);
        }
    });
});
