'use strict';

// Pure checks for everything a client can send. Nothing here throws.

const util = require('./util');

const isObject = (value) => value !== null && typeof value === 'object';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// A screen size decides how much of the map a player is sent, so it is capped.
// Anything that is not a finite number keeps the fallback.
const screenSize = (value, min, max, fallback) =>
    Number.isFinite(value) ? clamp(value, min, max) : fallback;

const parseScreen = (data, limits, fallback) => {
    const source = isObject(data) ? data : {};
    return {
        screenWidth: screenSize(source.screenWidth, limits.minWidth, limits.maxWidth,
            fallback.screenWidth),
        screenHeight: screenSize(source.screenHeight, limits.minHeight, limits.maxHeight,
            fallback.screenHeight)
    };
};

// Returns a fresh {x, y}, or null when the target is unusable.
// Large values are clamped, not rejected: arrow keys send +/-Number.MAX_VALUE.
const parseTarget = (data, maxTarget) => {
    if (!isObject(data) || !Number.isFinite(data.x) || !Number.isFinite(data.y)) {
        return null;
    }
    return {
        x: clamp(data.x, -maxTarget, maxTarget),
        y: clamp(data.y, -maxTarget, maxTarget)
    };
};

// Returns the only join fields the server accepts, or null for a bad name.
const parseJoin = (data, config) => {
    if (!isObject(data) || typeof data.name !== 'string' ||
        data.name.length > config.maxNameLength || !util.validNick(data.name)) {
        return null;
    }
    const screen = parseScreen(data, config.screen, {
        screenWidth: config.screen.defaultWidth,
        screenHeight: config.screen.defaultHeight
    });
    return { name: data.name, ...screen };
};

module.exports = {
    parseScreen,
    parseTarget,
    parseJoin
};
