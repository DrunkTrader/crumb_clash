'use strict';

// Computer players. A bot is an ordinary Player without a socket: it moves,
// eats and is eaten by the same rules; only its target is chosen here.

const {Player} = require('../map/player');

// Players cannot type a space, so these names cannot be imitated.
const NAMES = ['Mira', 'Kofi', 'Anh', 'Luz', 'Ravi', 'Ines', 'Tomo', 'Zuri', 'Pavel', 'Noor', 'Dede', 'Sami']
    .map((name) => 'Bot ' + name);

// A bot runs from cells this much heavier than its own, and chases cells
// that it outweighs by this much.
const THREAT_RATIO = 1.1;
const PREY_RATIO = 1.3;
// Length of the target offset; long enough for full speed.
const REACH = 300;

const biggest = (cells) => cells.reduce((best, cell) => cell.mass > best.mass ? cell : best);

const nearest = (from, points) => {
    let best = null;
    let bestDistance = Infinity;
    for (const point of points) {
        const distance = Math.hypot(point.x - from.x, point.y - from.y);
        if (distance < bestDistance) {
            best = point;
            bestDistance = distance;
        }
    }
    return {point: best, distance: bestDistance};
};

// A target is an offset from the player's centre.
const towards = (player, x, y) => {
    const dx = x - player.x;
    const dy = y - player.y;
    const length = Math.hypot(dx, dy) || 1;
    return {x: dx / length * REACH, y: dy / length * REACH};
};

// Where this bot wants to go: away from danger, else after prey, else to food.
const decide = (bot, players, food, config) => {
    const own = biggest(bot.cells);
    const threats = [];
    const prey = [];
    for (const other of players) {
        if (other === bot) continue;
        for (const cell of other.cells) {
            if (cell.mass > own.mass * THREAT_RATIO) threats.push(cell);
            else if (cell.mass * PREY_RATIO < own.mass) prey.push(cell);
        }
    }

    const threat = nearest(own, threats);
    if (threat.point && threat.distance - threat.point.radius < config.bots.sight) {
        // Aim away from the threat, but inside the map so it slides along walls.
        const away = towards(bot, 2 * bot.x - threat.point.x, 2 * bot.y - threat.point.y);
        const margin = own.radius + 100;
        const x = Math.min(config.gameWidth - margin, Math.max(margin, bot.x + away.x));
        const y = Math.min(config.gameHeight - margin, Math.max(margin, bot.y + away.y));
        return towards(bot, x, y);
    }

    // A very large bot stops growing on purpose, so it cannot take over an arena.
    if (bot.massTotal <= config.bots.maxMass) {
        const victim = nearest(own, prey);
        if (victim.point && victim.distance < config.bots.sight) {
            return towards(bot, victim.point.x, victim.point.y);
        }
        const meal = nearest(own, food);
        if (meal.point) return towards(bot, meal.point.x, meal.point.y);
    }

    return towards(bot, config.gameWidth / 2, config.gameHeight / 2);
};

let created = 0;

const createBot = (position, config, takenNames) => {
    const bot = new Player('bot:' + (++created));
    bot.isBot = true;
    bot.init(position, config.defaultPlayerMass);
    const free = NAMES.filter((name) => !takenNames.has(name));
    bot.name = free.length ? free[Math.floor(Math.random() * free.length)] : NAMES[created % NAMES.length];
    return bot;
};

module.exports = {
    decide,
    createBot
};
