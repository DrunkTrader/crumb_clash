'use strict';

// Writes the pictures that must exist as files, drawn by the same code as the
// game: the 1024x1024 logo for the app listing, and the static images used by
// the icon and the privacy page. No dependency: the PNG is written with zlib.
//
//   node scripts/export-art.js [listing logo path]

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const IMAGES = path.join(ROOT, 'src', 'client', 'img');
const LISTING = process.argv[2] || path.join(ROOT, '..', 'gan-harness', 'logo-1024.png');

const CRC = Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

const crc32 = (data) => {
    let c = 0xffffffff;
    for (const byte of data) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const result = Buffer.alloc(body.length + 8);
    result.writeUInt32BE(data.length, 0);
    body.copy(result, 4);
    result.writeUInt32BE(crc32(body), body.length + 4);
    return result;
};

// A picture that can be painted with rectangles; starts transparent.
const picture = (width, height) => {
    const pixels = Buffer.alloc(width * height * 4);
    const rect = (x, y, w, h, color) => {
        const value = parseInt(color.slice(1), 16);
        for (let j = Math.max(0, y); j < Math.min(height, y + h); j++) {
            for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) {
                pixels.writeUInt32BE((value * 256 + 255) >>> 0, (j * width + i) * 4);
            }
        }
    };
    const png = (scale = 1) => {
        const wide = width * scale;
        const raw = Buffer.alloc((wide * 4 + 1) * height * scale);
        for (let y = 0; y < height * scale; y++) {
            const at = y * (wide * 4 + 1);
            for (let x = 0; x < wide; x++) {
                const from = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
                pixels.copy(raw, at + 1 + x * 4, from, from + 4);
            }
        }
        const header = Buffer.alloc(13);
        header.writeUInt32BE(wide, 0);
        header.writeUInt32BE(height * scale, 4);
        header.set([8, 6, 0, 0, 0], 8);
        return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
            chunk('IDAT', zlib.deflateSync(raw, {level: 9})), chunk('IEND', Buffer.alloc(0))]);
    };
    return {width, height, rect, png};
};

// Enough of a canvas for ground.js, which only fills rectangles.
global.document = {
    createElement: () => {
        let made;
        const result = {
            width: 0,
            height: 0,
            getContext: () => ({
                fillStyle: '#000000',
                fillRect(x, y, w, h) {
                    made = made || picture(result.width, result.height);
                    made.rect(x, y, w, h, this.fillStyle);
                }
            }),
            picture: () => made
        };
        return result;
    }
};

const logo = require('../src/client/js/logo');
const ground = require('../src/client/js/ground');
const {biomeFor} = require('../src/client/js/biome');

const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, data);
    console.log('wrote', path.relative(ROOT, file), data.length, 'bytes');
};

const full = picture(logo.SIZE, logo.SIZE);
logo.logoRects().forEach((r) => full.rect(...r));
write(LISTING, full.png(1024 / logo.SIZE));
write(path.join(IMAGES, 'icon.png'), full.png());

const mark = picture(logo.MARK_WIDTH, logo.MARK_HEIGHT);
logo.markRects().forEach((r) => mark.rect(...r));
write(path.join(IMAGES, 'mark.png'), mark.png());

// The public arena's ground, behind the privacy page.
const biome = biomeFor(null);
write(path.join(IMAGES, 'ground.png'), ground.baseTile(biome).picture().png());
write(path.join(IMAGES, 'props.png'), ground.propTile(biome).picture().png());
