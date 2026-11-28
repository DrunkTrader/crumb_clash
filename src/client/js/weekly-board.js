// The arena's name, crest and weekly leaderboard on the start menu. Everything
// from the server is shown as text, never as markup.

const lettering = require('./lettering');
const scenery = require('./scenery');

const element = (id) => document.getElementById(id);

const BIOME_NAMES = { grass: 'Meadow', sand: 'Dunes', snow: 'Snowfield', night: 'Night' };

// Marks an entry whose name comes from a sign-in. Guests cannot type this.
const badge = () => {
    const mark = document.createElement('i');
    mark.className = 'badge';
    mark.title = 'Signed in';
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', 'signed in');
    return mark;
};

const row = ({ name, mass, signedIn }, i) => {
    const item = document.createElement('li');
    const rank = document.createElement('b');
    const who = document.createElement('span');
    const score = document.createElement('b');
    rank.className = 'rank';
    rank.textContent = i + 1;
    who.className = 'who';
    who.textContent = name;
    if (signedIn) who.append(badge());
    score.className = 'score';
    score.textContent = mass;
    item.append(rank, who, score);
    return item;
};

// `arenaId` is what the page address asked for; null means the public arena.
const createBoard = (arenaId, onArena = () => {}) => {
    const url = '/api/arenas/' + encodeURIComponent(arenaId === null ? 'public' : arenaId) + '/leaderboard';
    let latest = 0;
    let known = false;

    const status = (text) => {
        element('weeklyStatus').textContent = text;
        element('weeklyStatus').hidden = !text;
    };

    const showCrest = (name) => {
        element('arenaCrest').replaceChildren(scenery.crest(arenaId, 4, 'Crest of ' + name));
        element('weeklyCrest').replaceChildren(scenery.crest(arenaId, 2));
        const biome = element('startMenuWrapper').dataset.biome;
        element('arenaKind').textContent = (arenaId === null ? 'Open to everyone' : 'Private arena') +
            ' · ' + BIOME_NAMES[biome] + ' ground';
    };

    const loaded = () => {
        element('arenaLoading').hidden = true;
    };

    // The link points nowhere: say so and offer the public arena instead.
    const unknownArena = () => {
        loaded();
        element('arenaName').textContent = 'Arena not found';
        element('playEyebrow').textContent = 'This link';
        element('arenaCrest').replaceChildren(scenery.art('missing', 4));
        element('arenaKind').textContent = '';
        element('arenaMissing').hidden = false;
        element('joinForm').hidden = true;
        element('weekly').hidden = true;
        element('share').hidden = true;
        element('startButton').disabled = true;
    };

    const render = ({ arena, entries }) => {
        loaded();
        known = true;
        element('arenaName').textContent = arena.name;
        showCrest(arena.name);
        element('weeklyArena').textContent = arena.name;
        element('weeklyList').replaceChildren(...entries.map(row));
        element('weeklyEmpty').hidden = entries.length > 0;
        status('');
        onArena(arena);
    };

    const refresh = async () => {
        const request = ++latest;
        element('weeklyRetry').hidden = true;
        if (!known) {
            status('Fetching this week’s scores…');
            element('arenaLoading').hidden = false;
        }
        try {
            const response = await fetch(url, { cache: 'no-store' });
            if (request !== latest) return;
            if (response.status === 404 || response.status === 400) {
                unknownArena();
                return;
            }
            if (!response.ok) throw new Error('status ' + response.status);
            const data = await response.json();
            if (request === latest) render(data);
        } catch (err) {
            if (request !== latest) return;
            loaded();
            element('weeklyList').replaceChildren();
            element('weeklyEmpty').hidden = true;
            if (!known) {
                const name = arenaId === null ? 'Public arena' : 'Private arena';
                element('arenaName').textContent = name;
                showCrest(name);
            }
            status('Could not load the leaderboard. Check your connection.');
            element('weeklyRetry').hidden = false;
        }
    };

    element('weeklyRetry').onclick = refresh;
    element('arenaLoading').prepend(scenery.progress());
    element('weeklyEmptyArt').replaceChildren(scenery.art('podium', 5));
    element('missingHome').onclick = () => window.location.assign('/');
    element('loadingBack').hidden = arenaId === null;
    lettering.setText(element('weeklyRetry'), 'Retry');

    return { refresh };
};

module.exports = createBoard;
