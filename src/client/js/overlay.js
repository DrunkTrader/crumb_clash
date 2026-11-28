// Messages over the page (connection, removal, death, payment) and short notices.

const lettering = require('./lettering');
const scenery = require('./scenery');

const element = (id) => document.getElementById(id);
// What lies behind, kept out of reach of keyboard and screen reader meanwhile.
const BEHIND = ['gameAreaWrapper', 'startMenuWrapper'];
let noticeTimer = null;
let cameFrom = null;
let onEscape = null;

const setBehind = (inert) => BEHIND.forEach((id) => { element(id).inert = inert; });

const hide = () => {
    if (element('netOverlay').hidden) return;
    element('netOverlay').hidden = true;
    onEscape = null;
    setBehind(false);
    if (cameFrom && cameFrom.isConnected && cameFrom.focus) cameFrom.focus();
    cameFrom = null;
};

// `actions` is a list of [label, handler]; the first one is the main choice.
// `art` names a picture, `busy` adds progress blocks (true, or [done, total]),
// `tag` is a small label above the title, and Escape runs `escape`.
const show = (title, text, actions = [], { art, busy, tag, escape } = {}) => {
    if (element('netOverlay').hidden) cameFrom = document.activeElement;
    onEscape = escape || null;
    // A hint still on screen would lie across the buttons.
    element('notice').hidden = true;
    lettering.setText(element('netTitle'), title);
    element('netText').textContent = text;
    element('netTag').textContent = tag || '';
    element('netTag').hidden = !tag;
    const pictures = [];
    if (art) pictures.push(scenery.art(art, 5));
    if (busy) pictures.push(Array.isArray(busy) ? scenery.progress(busy[1], busy[0]) : scenery.progress());
    element('netArt').replaceChildren(...pictures);
    element('netActions').replaceChildren(...actions.map(([label, handler], i) => {
        const button = document.createElement('button');
        button.type = 'button';
        lettering.setText(button, label);
        if (i === 0) button.className = 'primary';
        button.onclick = handler;
        return button;
    }));
    element('netOverlay').hidden = false;
    setBehind(true);
    element('netCard').focus();
};

element('netOverlay').addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && onEscape) {
        event.preventDefault();
        onEscape();
    }
});

const notice = (text) => {
    const box = element('notice');
    box.textContent = text;
    box.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { box.hidden = true; }, 4000);
};

module.exports = {
    show,
    hide,
    notice
};
