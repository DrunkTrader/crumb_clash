// The live board and own mass over the game. Names are set as text only.

const lettering = require('./lettering');

const element = (id) => document.getElementById(id);
const SHOWN_ON_SMALL_SCREENS = 5;
const TITLE = 'Right now';

const part = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
};

// Built once; the same node goes back on top of every new list.
let title = null;
const heading = () => {
    if (!title) {
        title = part('div', 'title', '');
        title.append(lettering.word(TITLE.toUpperCase(), 2, '#1d2226'), lettering.spoken(TITLE));
    }
    return title;
};

const showLeaderboard = (entries, ownId) => {
    const small = window.innerWidth < 600 || window.innerHeight < 500;
    const rows = [heading()];
    entries.forEach(({ id, name, signedIn }, i) => {
        const own = id === ownId;
        // On a phone: the top few, and always yourself.
        if (small && i >= SHOWN_ON_SMALL_SCREENS && !own) return;
        const row = part('div', own ? 'row me' : 'row', '');
        row.append(part('b', 'rank', i + 1), part('span', 'who', name || 'Unnamed'));
        if (signedIn) {
            // A neutral mark; guests cannot type it.
            const badge = part('i', 'badge', '');
            badge.title = 'Signed in';
            badge.setAttribute('role', 'img');
            badge.setAttribute('aria-label', 'signed in');
            row.append(badge);
        }
        rows.push(row);
    });
    element('status').replaceChildren(...rows);
};

const showMass = (mass) => {
    const text = String(Math.round(mass || 0));
    if (element('hudMass').textContent !== text) element('hudMass').textContent = text;
};

const reset = () => {
    element('status').replaceChildren();
    showMass(0);
};

module.exports = {
    showLeaderboard,
    showMass,
    reset
};
