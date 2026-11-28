var io = require('socket.io-client');
var { createRenderer } = require('./render');
var { biomeFor } = require('./biome');
var { createFacing } = require('./facing');
var lettering = require('./lettering');
var scenery = require('./scenery');
var Canvas = require('./canvas');
var global = require('./global');
var overlay = require('./overlay');
var createBoard = require('./weekly-board');
var { createRetry } = require('./retry');
var hud = require('./hud');
var account = require('./account');
var renderShare = require('./share');
var { setupMenu } = require('./menu');
require('./settings');

var playerNameInput = document.getElementById('playerNameInput');
var socket = null;
// From Play (or a reconnect) until the server's 'welcome'.
var joining = false;
// Between 'welcome' and death.
var alive = false;
var rejoining = false;
var touchHintShown = false;

// The arena in the page address; null means the public one.
var arenaId = new URLSearchParams(window.location.search).get('arena');
var board;
var biome = biomeFor(arenaId);
var facing = createFacing();
var keysHintShown = false;

var debug = function (args) {
    if (console && console.log) {
        console.log(args);
    }
};

if (/Android|webOS|iPhone|iPad|iPod|BlackBerry/i.test(navigator.userAgent)) {
    global.mobile = true;
}

// The menu can be zoomed. Going into the game resets the zoom and holds it, since
// the game area takes no pinch to undo it.
const viewport = document.querySelector('meta[name="viewport"]');
const menuViewport = viewport.content;

function showGame() {
    viewport.content = menuViewport + ', maximum-scale=1.0, user-scalable=no';
    document.getElementById('startMenuWrapper').hidden = true;
    document.getElementById('gameAreaWrapper').hidden = false;
    if (!global.animLoopHandle)
        animloop();
}

function showMenu() {
    viewport.content = menuViewport;
    overlay.hide();
    document.getElementById('notice').hidden = true;
    document.getElementById('gameAreaWrapper').hidden = true;
    document.getElementById('startMenuWrapper').hidden = false;
    if (global.animLoopHandle) {
        window.cancelAnimationFrame(global.animLoopHandle);
        global.animLoopHandle = undefined;
    }
    board.refresh();
}

function playSound(id) {
    // Sound is optional: some browsers refuse it.
    const played = document.getElementById(id).play();
    if (played) played.catch(() => {});
}

function openSocket() {
    global.kicked = false;
    const query = { type: 'player' };
    if (arenaId !== null) query.arena = arenaId;
    // Retries are handled here, not by the library, so the player can see them.
    // The session token goes in the handshake body, never in the address.
    const auth = account.state.token ? { token: account.state.token } : {};
    socket = io({ query, auth, transports: ['websocket'], reconnection: false, forceNew: true });
    setupSocket(socket);
    window.canvas.socket = socket;
    global.socket = socket;
}

function closeSocket() {
    const old = socket;
    socket = null; // first, so its 'disconnect' is not taken for a lost connection
    if (old) old.close();
}

// Gives up the current game and goes back to the menu.
function leaveGame() {
    retry.reset();
    closeSocket();
    joining = alive = rejoining = false;
    global.gameStart = false;
    showMenu();
}

const retry = createRetry({
    connect: openSocket,
    waiting: (attempt, attempts) => {
        overlay.show('Connection lost', 'Reconnecting, attempt ' + attempt + ' of ' + attempts + '...',
            [['Back to menu', leaveGame]], { art: 'unplugged', busy: [attempt, attempts], escape: leaveGame });
    },
    gaveUp: () => {
        overlay.show('Could not reconnect', 'The server did not answer. Check your connection, then try again.', [
            ['Reconnect', () => {
                retry.reset();
                overlay.show('Connection lost', 'Reconnecting...', [['Back to menu', leaveGame]],
                    { art: 'unplugged', busy: true, escape: leaveGame });
                openSocket();
            }],
            ['Back to menu', leaveGame]
        ], { art: 'unplugged', escape: leaveGame });
    }
});

function connectionLost() {
    const wasPlaying = alive || joining;
    closeSocket();
    // On the menu or the death screen nothing is lost; Play connects afresh.
    if (!wasPlaying) return;
    alive = false;
    joining = true;
    rejoining = true;
    global.gameStart = false;
    retry.lost();
}

function startGame() {
    // A second press while the first is still on its way does nothing.
    if (joining || alive || document.getElementById('startButton').disabled) return;

    // Signed in, the server takes the name from Pi.
    const signedIn = Boolean(account.state.token);
    const name = signedIn ? '' : playerNameInput.value;
    const valid = /^\w*$/.test(name);
    document.getElementById('nameError').hidden = valid;
    if (!valid) return;

    joining = true;
    playerNameInput.blur();
    global.playerName = name.substring(0, 25);

    global.screen.width = window.innerWidth;
    global.screen.height = window.innerHeight;

    overlay.hide();
    hud.reset();
    facing.clear();
    showGame();
    playSound('spawn_cell');
    overlay.show('Joining...', 'Finding you a spot in the arena.', [['Back to menu', leaveGame]],
        { busy: true, escape: leaveGame });
    if (!socket) {
        openSocket(); // asks to join once connected
    } else if (socket.connected) {
        socket.emit('respawn');
    }
}

// One stray tap must not throw a game away.
function askLeave() {
    if (!alive) {
        leaveGame();
        return;
    }
    const stay = () => { overlay.hide(); c.focus(); };
    overlay.show('Leave this game?', 'Your current mass is lost.', [
        ['Keep playing', stay],
        ['Leave', leaveGame]
    ], { art: 'door', escape: stay });
}

// One tap back into the same arena, with the same name.
function rejoin() {
    retry.reset();
    closeSocket();
    joining = alive = rejoining = false;
    startGame();
}

window.onload = function () {

    const menu = document.getElementById('startMenuWrapper');
    scenery.backdrop(menu, arenaId);
    document.getElementById('brandMark').replaceChildren(scenery.mark());
    lettering.apply(menu);

    board = createBoard(arenaId, (arena) => {
        document.getElementById('hudArena').textContent = arena.name;
        if (arena.id !== 'public') {
            document.getElementById('share').hidden = false;
            const here = document.getElementById('shareHere');
            if (!here.children.length) {
                renderShare(here, '/?arena=' + encodeURIComponent(arena.id), { id: arenaId, name: arena.name });
            }
        }
    });
    document.getElementById('emptyPlay').onclick = () => {
        menu.scrollTop = 0;
        startGame();
    };
    board.refresh();

    // A connection made under another identity is not reused.
    let token = null;
    account.onChange((state) => {
        if (state.token !== token && !alive && !joining) closeSocket();
        token = state.token;
    });
    setupMenu();

    document.getElementById('startButton').onclick = startGame;
    document.getElementById('leaveButton').onclick = askLeave;

    playerNameInput.addEventListener('keypress', function (e) {
        var key = e.which || e.keyCode;
        if (key === global.KEY_ENTER) startGame();
    });
};

// TODO: Break out into GameControls.

var player = {
    id: -1,
    x: global.screen.width / 2,
    y: global.screen.height / 2,
    screenWidth: global.screen.width,
    screenHeight: global.screen.height,
    target: { x: global.screen.width / 2, y: global.screen.height / 2 }
};
global.player = player;

var foods = [];
var viruses = [];
var fireFood = [];
var users = [];
var leaderboard = [];
var target = { x: player.x, y: player.y };
global.target = target;

window.canvas = new Canvas();

// The input canvas also shows the world. Its size stays the screen size, which
// the steering maths relies on.
var c = window.canvas.cv;
var renderer = createRenderer(c, document.getElementById('labels'));
const gameArea = document.getElementById('gameAreaWrapper');
gameArea.dataset.biome = biome;
lettering.apply(gameArea);

// Acts on touch-down: a second finger often produces no 'click'.
function bindAction(id, act) {
    const button = document.getElementById(id);
    button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        act();
    });
    // Keyboard activation only; taps were handled above.
    button.addEventListener('click', (event) => {
        if (event.detail === 0) act();
    });
}

bindAction('feed', () => {
    if (!socket) return;
    socket.emit('1');
    window.canvas.reenviar = false;
});

bindAction('split', () => {
    if (!socket) return;
    playSound('split_cell');
    socket.emit('2');
    window.canvas.reenviar = false;
});

// socket stuff.
function setupSocket(current) {
    // Events from a connection that has been given up are ignored.
    const lost = () => {
        if (current === socket) connectionLost();
    };
    current.on('connect_error', lost);
    current.on('disconnect', lost);
    current.on('connect', () => {
        if (joining) current.emit('respawn');
    });

    // Handle connection.
    current.on('welcome', function (playerSettings, gameSizes) {
        joining = false;
        alive = true;
        retry.connected();
        overlay.hide();
        if (rejoining) {
            rejoining = false;
            overlay.notice('Reconnected. You restarted at starting mass.');
        } else if (!touchHintShown && window.matchMedia('(pointer: coarse)').matches) {
            touchHintShown = true;
            overlay.notice('Drag on the field to steer. Split and Eject are below.');
        } else if (!keysHintShown && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            keysHintShown = true;
            overlay.notice('Eat dots to grow. Bigger cells can eat you.');
        }
        player = playerSettings;
        player.name = global.playerName;
        player.screenWidth = global.screen.width;
        player.screenHeight = global.screen.height;
        player.target = window.canvas.target;
        global.player = player;
        current.emit('gotit', {
            name: player.name,
            screenWidth: player.screenWidth,
            screenHeight: player.screenHeight
        });
        global.gameStart = true;
        c.focus();
        global.game.width = gameSizes.width;
        global.game.height = gameSizes.height;
        resize();
    });

    current.on('leaderboard', (data) => {
        leaderboard = data.leaderboard;
        hud.showLeaderboard(leaderboard, player.id);
    });

    // Handle movement.
    current.on('serverTellPlayerMove', function (playerData, userData, foodsList, massList, virusList) {
        player.x = playerData.x;
        player.y = playerData.y;
        player.hue = playerData.hue;
        player.massTotal = playerData.massTotal;
        hud.showMass(player.massTotal);
        player.cells = playerData.cells;
        users = userData;
        facing.update(userData);
        foods = foodsList;
        viruses = virusList;
        fireFood = massList;
    });

    // Death.
    current.on('RIP', function () {
        alive = false;
        global.gameStart = false;
        overlay.show('You were eaten', 'You reached mass ' + Math.round(player.massTotal || 0) + '.',
            [['Play again', startGame], ['Menu', showMenu]], { art: 'eaten', escape: showMenu });
    });

    // The server turned us away on purpose, so there is no automatic retry.
    current.on('kick', function (reason) {
        if (current !== socket) return;
        global.kicked = true;
        global.gameStart = false;
        joining = alive = rejoining = false;
        retry.reset();
        closeSocket();
        if (reason.indexOf('Your Pi sign-in has expired') === 0) account.forget();
        const missing = reason === 'Arena not found.';
        const actions = [['Back to menu', leaveGame]];
        if (missing) actions.unshift(['Play public arena', () => window.location.assign('/')]);
        else actions.unshift(['Rejoin', rejoin]);
        overlay.show(missing ? 'Arena not found' : 'You were removed',
            missing ? 'This link does not lead to an arena any more.' : reason, actions,
            { art: missing ? 'missing' : 'door', escape: leaveGame });
    });
}

window.requestAnimFrame = (function () {
    return window.requestAnimationFrame ||
        window.webkitRequestAnimationFrame ||
        window.mozRequestAnimationFrame ||
        window.msRequestAnimationFrame ||
        function (callback) {
            window.setTimeout(callback, 1000 / 60);
        };
})();

window.cancelAnimFrame = (function (handle) {
    return window.cancelAnimationFrame ||
        window.mozCancelAnimationFrame;
})();

function animloop() {
    global.animLoopHandle = window.requestAnimFrame(animloop);
    gameLoop();
}

// Filled in afresh each frame, so that drawing allocates nothing here.
var scene = { screen: global.screen, game: global.game, facing: facing };

function gameLoop() {
    if (global.gameStart) {
        scene.player = player;
        scene.users = users;
        scene.foods = foods;
        scene.viruses = viruses;
        scene.fireFood = fireFood;
        // The "Dark field" option puts any arena on its night ground.
        scene.biome = global.darkField ? 'night' : biome;
        scene.border = global.borderDraw;
        scene.showMass = global.toggleMassState === 1;
        // The HUD's accent follows the ground being drawn.
        if (gameArea.dataset.biome !== scene.biome) gameArea.dataset.biome = scene.biome;
        renderer.draw(scene);

        if (socket) socket.emit('0', window.canvas.target); // playerSendTarget "Heartbeat".
    }
}

window.addEventListener('resize', resize);

function resize() {
    if (!socket) return;

    player.screenWidth = c.width = global.screen.width = window.innerWidth;
    player.screenHeight = c.height = global.screen.height = window.innerHeight;

    socket.emit('windowResized', { screenWidth: global.screen.width, screenHeight: global.screen.height });
}
