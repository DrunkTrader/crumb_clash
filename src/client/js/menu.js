// The sign-in and "create your arena" parts of the start menu.

const account = require('./account');
const api = require('./api');
const lettering = require('./lettering');
const renderShare = require('./share');
const scenery = require('./scenery');

const element = (id) => document.getElementById(id);
const label = (id, text) => lettering.setText(element(id), text);
const ARENA_NAME = /^[\w ]{1,30}$/;
let busy = false;

const say = (id, text, bad = false) => {
    element(id).textContent = text;
    element(id).classList.toggle('bad', bad);
};

const idOf = (url) => new URL(url, window.location.origin).searchParams.get('arena');

const showCreated = (arena) => {
    renderShare(element('createdShare'), arena.url, { id: idOf(arena.url), name: arena.name });
    element('createdOpen').href = arena.url;
    element('created').hidden = false;
    say('hostStatus', '"' + arena.name + '" is ready. Send the link to your people.');
    element('created').scrollIntoView({ block: 'nearest' });
    element('createdTitle').focus({ preventScroll: true });
};

// Paid for, but Pi has not confirmed it yet. Asking again makes the server check.
const pendingItem = ({ name }) => {
    const item = document.createElement('li');
    item.className = 'pending';
    const text = document.createElement('span');
    text.textContent = name + ': payment received, waiting for Pi to confirm. You will not pay twice. ';
    const again = document.createElement('button');
    again.type = 'button';
    lettering.setText(again, 'Check again');
    again.onclick = () => {
        again.disabled = true;
        lettering.setText(again, 'Checking...');
        listArenas();
    };
    item.append(text, again);
    return item;
};

const arenaItem = ({ name, url }) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const text = document.createElement('span');
    link.href = url;
    text.textContent = name;
    link.append(scenery.crest(idOf(url), 2), text);
    item.append(link);
    return item;
};

const listArenas = async () => {
    const { token } = account.state;
    element('myArenas').hidden = true;
    if (!token) return;
    try {
        const { arenas, pending = [] } = await api('/api/me/arenas', { token });
        element('myArenaList').replaceChildren(...pending.map(pendingItem), ...arenas.map(arenaItem));
        element('myArenas').hidden = !(arenas.length || pending.length) || account.state.token !== token;
    } catch (err) {
        // The rest of the menu works without the list. A signed-in host is told,
        // so that a pending arena is not silently missing.
        // An error already on screen says more, so it stays.
        if (!element('hostStatus').classList.contains('bad')) {
            say('hostStatus', 'Could not load your arenas: ' + err.message, true);
        }
    }
};

const showAccount = ({ config, username }) => {
    const mode = config ? config.mode : 'off';
    const input = element('playerNameInput');
    element('devBanner').hidden = mode !== 'mock';
    document.body.classList.toggle('dev', mode === 'mock');

    element('signInButton').hidden = mode === 'off' || Boolean(username);
    label('signInButton', mode === 'mock' ? 'Sign in (pretend)' : 'Sign in with Pi');
    element('signOutButton').hidden = !username;
    if (username) {
        if (!input.readOnly) input.dataset.guest = input.value;
        input.value = username;
    } else if (input.readOnly) {
        input.value = input.dataset.guest || '';
    }
    input.readOnly = Boolean(username);
    element('nameLabel').textContent = username ? 'Playing under your Pi name' : 'Your name';
    if (username) element('nameError').hidden = true;

    if (mode === 'off') say('accountStatus', 'Pi sign-in is not set up on this server. You can play as a guest.');
    else say('accountStatus', username ? 'Signed in.' : 'Guests can play. Sign in to host an arena.');

    // Hosting off, sign-in needed, or ready to pay.
    const off = Boolean(config) && mode === 'off';
    element('hostOff').hidden = !off;
    element('hostForm').hidden = off;
    element('hostGate').hidden = !config || off || Boolean(username);
    element('createButton').disabled = !config || off || busy;
    element('newArenaName').disabled = off;
    if (config) {
        label('createButton', (username ? 'Create arena' : 'Sign in and create') + ' (' + config.fee + '\u00a0Pi)');
        if (element('hostStatus').textContent === CHECKING) say('hostStatus', '');
    }
    listArenas();
};

const CHECKING = 'Checking whether hosting is on…';

const setBusy = (value) => {
    busy = value;
    element('createButton').disabled = value;
    element('signInButton').disabled = value;
};

const runPayment = async (work) => {
    setBusy(true);
    element('hostRetry').hidden = true;
    element('created').hidden = true;
    try {
        const { arena } = await work();
        showCreated(arena);
        listArenas();
    } catch (err) {
        if (err.status === 401) account.forget();
        say('hostStatus', err.message, true);
        // Shows the arena as pending if the payment got that far.
        listArenas();
        if (err.retry) {
            element('hostRetry').hidden = false;
            element('hostRetry').onclick = () => runPayment(err.retry);
        }
    } finally {
        setBusy(false);
    }
};

const create = () => {
    const name = element('newArenaName').value.trim();
    if (!ARENA_NAME.test(name)) {
        say('hostStatus', 'Give the arena a name of 1 to 30 letters, numbers, spaces or underscores.', true);
        element('newArenaName').setAttribute('aria-invalid', 'true');
        element('newArenaName').focus();
        return;
    }
    element('newArenaName').removeAttribute('aria-invalid');
    runPayment(async () => {
        if (!account.state.token) {
            say('hostStatus', 'Signing you in...');
            // An earlier payment finished just now: show that arena, ask for no new one.
            const earlier = await account.signIn();
            if (earlier) return earlier;
        }
        return account.payForArena(name, (step) => say('hostStatus', step));
    });
};

const signIn = async () => {
    setBusy(true);
    say('accountStatus', 'Waiting for Pi...');
    try {
        await account.signIn();
    } catch (err) {
        say('accountStatus', err.message, true);
    } finally {
        setBusy(false);
        element('createButton').disabled = account.state.config.mode === 'off';
    }
};

const recovered = (result, error) => {
    if (error) say('hostStatus', 'An earlier payment could not be finished: ' + error.message, true);
    else if (result.status === 'completed') {
        showCreated(result.arena);
        listArenas();
    } else say('hostStatus', 'An earlier payment was started but never paid. You were not charged.');
};

const loadAccount = async () => {
    say('hostStatus', CHECKING);
    try {
        await account.load();
    } catch (err) {
        say('hostStatus', 'Could not check whether hosting is on. Retry beside the Play button.', true);
        say('accountStatus', err.message + ' ', true);
        const retry = document.createElement('button');
        retry.type = 'button';
        lettering.setText(retry, 'Retry');
        retry.onclick = loadAccount;
        element('accountStatus').append(retry);
    }
};

const setupMenu = () => {
    account.onChange(showAccount);
    account.onRecovered(recovered);
    element('signInButton').onclick = signIn;
    element('signOutButton').onclick = account.signOut;
    element('createButton').onclick = create;
    element('hostOffPlay').onclick = () => element('startButton').click();
    element('hostGateArt').replaceChildren(scenery.art('lock', 3));
    element('hostOffArt').replaceChildren(scenery.art('lock', 3));
    loadAccount();
};

module.exports = {
    setupMenu
};
