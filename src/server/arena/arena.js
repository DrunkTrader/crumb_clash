'use strict';

// One world with its own players, bots and loops. It runs only while at least
// one human is alive in it. The movement and eating code is the original game's.

const SAT = require('sat');
const util = require('../lib/util');
const validate = require('../lib/validate');
const mapUtils = require('../map/map');
const bots = require('./bots');
const {getPosition} = require('../lib/entityUtils');

const Vector = SAT.Vector;

class Arena {
    // `manager` gives {config, guard, store, joinRefusal(arena), released(arena)}.
    constructor(id, manager) {
        this.id = id;
        this.manager = manager;
        this.config = manager.config;
        this.map = new mapUtils.Map(this.config);
        this.sockets = new Map(); // socket id -> socket, for players who have joined
        this.members = new Set(); // every connected socket id
        this.addresses = new Map(); // socket id -> client address
        this.accounts = new Map(); // socket id -> Pi uid, for signed-in players
        this.steering = new Map(); // socket id -> {x, y, at}: when the steering last changed
        this.leaderboard = [];
        this.leaderboardChanged = false;
        this.timers = null;
        this.failed = false;
        this.initMassLog = util.mathLog(this.config.defaultPlayerMass, this.config.slowBase);
    }

    get running() {
        return this.timers !== null;
    }

    humanCount() {
        return this.map.players.data.filter((player) => !player.isBot).length;
    }

    // Living human players from one client address.
    humansFrom(address) {
        return this.map.players.data
            .filter((player) => !player.isBot && this.addresses.get(player.id) === address).length;
    }

    generateSpawnpoint() {
        const radius = util.massToRadius(this.config.defaultPlayerMass);
        return getPosition(this.config.newPlayerInitialPosition === 'farthest', radius, this.map.players.data);
    }

    // A bug in one arena's loop must not take the other arenas down.
    guarded(step) {
        return () => {
            try {
                step.call(this);
            } catch (err) {
                if (!this.failed) console.error('[ERROR] Arena loop failed', err);
                this.failed = true;
            }
        };
    }

    start() {
        if (this.running) return;
        const config = this.config;
        this.map.balanceMass(config.foodMass, config.gameMass, config.maxFood, config.maxVirus);
        this.rebalanceBots();
        this.timers = [
            setInterval(this.guarded(this.tickGame), 1000 / 60),
            setInterval(this.guarded(this.gameloop), 1000),
            setInterval(this.guarded(this.sendUpdates), 1000 / config.networkUpdateFactor),
            setInterval(this.guarded(this.thinkBots), config.bots.thinkMs)
        ];
    }

    stop() {
        if (!this.running) return;
        this.timers.forEach(clearInterval);
        this.timers = null;
        this.map.players.data = this.map.players.data.filter((player) => !player.isBot);
        this.leaderboard = [];
        this.leaderboardChanged = false;
    }

    stopIfIdle() {
        if (this.humanCount() === 0) this.stop();
    }

    // Bots fill the arena up to the target and make room as humans join.
    rebalanceBots() {
        const players = this.map.players;
        const wanted = Math.max(0, this.config.bots.count - this.humanCount());
        const current = players.data.filter((player) => player.isBot);
        if (current.length > wanted) {
            const leaving = new Set(current.sort((a, b) => a.massTotal - b.massTotal)
                .slice(0, current.length - wanted));
            players.data = players.data.filter((player) => !leaving.has(player));
        }
        const names = new Set(current.map((bot) => bot.name));
        for (let i = current.length; i < wanted; i++) {
            const bot = bots.createBot(this.generateSpawnpoint(), this.config, names);
            names.add(bot.name);
            players.pushNew(bot);
        }
    }

    thinkBots() {
        for (const player of this.map.players.data) {
            if (player.isBot) {
                player.target = bots.decide(player, this.map.players.data, this.map.food.data, this.config);
            }
        }
    }

    // Wires up one connection. It becomes a player in the world on 'gotit'.
    addPlayer(socket) {
        const {guard} = this.manager;
        const config = this.config;
        const currentPlayer = new mapUtils.playerUtils.Player(socket.id);
        this.members.add(socket.id);
        const address = socket.data && socket.data.address;
        if (address) this.addresses.set(socket.id, address);
        const user = socket.data && socket.data.user;
        if (user) this.accounts.set(socket.id, user.uid);

        // True only while this player is alive in the world.
        const isPlaying = () => this.map.players.findIndexByID(socket.id) > -1;
        const markJoined = guard.requireJoin(socket);
        // Set by 'welcome', used up by joining.
        let welcomed = false;

        // Like socket.on, but a failing handler can never take the process down,
        // and nothing queued behind a disconnect is run.
        const onClientEvent = (event, handler) => {
            socket.on(event, (data) => {
                if (!socket.connected) return;
                try {
                    handler(data);
                } catch (err) {
                    guard.handlerFailed(event, err);
                }
            });
        };

        onClientEvent('gotit', (data) => {
            if (!guard.allowJoin(socket)) return;
            // A repeated join, as from Play pressed twice, changes nothing.
            if (isPlaying()) return;

            // A signed-in player's name comes from Pi, whatever the page sends.
            const joinData = validate.parseJoin(user ? {...data, name: ''} : data, config);
            if (!joinData) {
                guard.kick(socket, 'Invalid username.');
                return;
            }
            if (!welcomed) return;
            const refusal = this.manager.joinRefusal(this, address);
            if (refusal) {
                guard.refuseFullWorld(socket, refusal);
                return;
            }
            markJoined();
            if (this.id !== 'public') this.manager.store.markUsed(this.id);
            welcomed = false;

            currentPlayer.init(this.generateSpawnpoint(), config.defaultPlayerMass);
            currentPlayer.clientProvidedData(joinData);
            if (user) {
                currentPlayer.name = user.username;
                currentPlayer.signedIn = true;
            }
            this.steering.set(socket.id, {x: 0, y: 0, at: Date.now()});
            this.sockets.set(socket.id, socket);
            this.map.players.pushNew(currentPlayer);
            if (this.running) this.rebalanceBots();
            else this.start();
        });

        onClientEvent('windowResized', (data) => {
            if (!isPlaying()) return;
            Object.assign(currentPlayer, validate.parseScreen(data, config.screen, currentPlayer));
        });

        // Also the first step of joining: the client asks for 'welcome' with it.
        // Ignored while alive, so it cannot be used to get away from a pursuer.
        onClientEvent('respawn', () => {
            if (!guard.allowJoin(socket) || isPlaying()) return;
            welcomed = true;
            socket.emit('welcome', currentPlayer, {
                width: config.gameWidth,
                height: config.gameHeight
            });
        });

        socket.on('disconnect', () => {
            this.map.players.removePlayerByID(currentPlayer.id);
            this.sockets.delete(socket.id);
            this.members.delete(socket.id);
            this.addresses.delete(socket.id);
            this.accounts.delete(socket.id);
            this.steering.delete(socket.id);
            this.stopIfIdle();
            if (this.members.size === 0) this.manager.released(this);
        });

        // Heartbeat function, update everytime.
        onClientEvent('0', (data) => {
            if (!isPlaying()) return;
            currentPlayer.setLastHeartbeat();
            const target = validate.parseTarget(data, config.maxTarget);
            const last = this.steering.get(socket.id);
            if (target && (target.x !== last.x || target.y !== last.y)) {
                this.steering.set(socket.id, {x: target.x, y: target.y, at: Date.now()});
            }
            if (target && (target.x !== currentPlayer.x || target.y !== currentPlayer.y)) {
                currentPlayer.target = target;
            }
        });

        onClientEvent('1', () => {
            if (!isPlaying()) return;
            // Fire food.
            const minCellMass = config.defaultPlayerMass + config.fireFood;
            for (let i = 0; i < currentPlayer.cells.length; i++) {
                if (currentPlayer.cells[i].mass >= minCellMass) {
                    currentPlayer.changeCellMass(i, -config.fireFood);
                    this.map.massFood.addNew(currentPlayer, i, config.fireFood);
                }
            }
        });

        onClientEvent('2', () => {
            if (!isPlaying()) return;
            currentPlayer.userSplit(config.limitSplit, config.defaultPlayerMass);
        });
    }

    // A silent or motionless player gives up the place.
    removeIfGone(player) {
        const socket = this.sockets.get(player.id);
        if (!socket) return;
        const now = Date.now();
        const steering = this.steering.get(player.id);
        if (player.lastHeartbeat < now - this.config.maxHeartbeatInterval) {
            this.manager.guard.kick(socket, 'The game stopped hearing from your device. ' +
                'This happens when you switch to another app or tab.');
        } else if (steering && steering.at < now - this.config.maxIdleMs) {
            this.manager.guard.kick(socket, 'You did not steer for a while, so your place was freed.');
        }
    }

    tickPlayer(currentPlayer) {
        const config = this.config;
        const map = this.map;
        if (!currentPlayer.isBot) this.removeIfGone(currentPlayer);

        currentPlayer.move(config.slowBase, config.gameWidth, config.gameHeight, this.initMassLog);

        const isEntityInsideCircle = (point, circle) => {
            return SAT.pointInCircle(new Vector(point.x, point.y), circle);
        };

        const canEatMass = (cell, cellCircle, cellIndex, mass) => {
            if (isEntityInsideCircle(mass, cellCircle)) {
                if (mass.id === currentPlayer.id && mass.speed > 0 && cellIndex === mass.num)
                    return false;
                if (cell.mass > mass.mass * 1.1)
                    return true;
            }

            return false;
        };

        const canEatVirus = (cell, cellCircle, virus) => {
            return virus.mass < cell.mass && isEntityInsideCircle(virus, cellCircle)
        }

        const cellsToSplit = [];
        for (let cellIndex = 0; cellIndex < currentPlayer.cells.length; cellIndex++) {
            const currentCell = currentPlayer.cells[cellIndex];

            const cellCircle = currentCell.toCircle();

            const eatenFoodIndexes = util.getIndexes(map.food.data, food => isEntityInsideCircle(food, cellCircle));
            const eatenMassIndexes = util.getIndexes(map.massFood.data, mass => canEatMass(currentCell, cellCircle, cellIndex, mass));
            const eatenVirusIndexes = util.getIndexes(map.viruses.data, virus => canEatVirus(currentCell, cellCircle, virus));

            if (eatenVirusIndexes.length > 0) {
                cellsToSplit.push(cellIndex);
                map.viruses.delete(eatenVirusIndexes)
            }

            let massGained = eatenMassIndexes.reduce((acc, index) => acc + map.massFood.data[index].mass, 0);

            map.food.delete(eatenFoodIndexes);
            map.massFood.remove(eatenMassIndexes);
            massGained += (eatenFoodIndexes.length * config.foodMass);
            currentPlayer.changeCellMass(cellIndex, massGained);
        }
        currentPlayer.virusSplit(cellsToSplit, config.limitSplit, config.defaultPlayerMass);
    }

    tickGame() {
        const map = this.map;
        map.players.data.forEach((player) => this.tickPlayer(player));
        map.massFood.move(this.config.gameWidth, this.config.gameHeight);

        map.players.handleCollisions((gotEaten, eater) => {
            const cellGotEaten = map.players.getCell(gotEaten.playerIndex, gotEaten.cellIndex);

            map.players.data[eater.playerIndex].changeCellMass(eater.cellIndex, cellGotEaten.mass);

            const playerDied = map.players.removeCell(gotEaten.playerIndex, gotEaten.cellIndex);
            if (playerDied) {
                const playerGotEaten = map.players.data[gotEaten.playerIndex];
                // Bots have no socket.
                const socket = this.sockets.get(playerGotEaten.id);
                if (socket) socket.emit('RIP');
                map.players.removePlayerByIndex(gotEaten.playerIndex);
            }
        });

        this.recordScores();
        // Only after the collision pass, which indexes into the player list.
        this.stopIfIdle();
    }

    // The weekly board takes its numbers from here only, and never from bots.
    recordScores() {
        const {store} = this.manager;
        const week = store.currentWeek();
        for (const player of this.map.players.data) {
            if (player.isBot) continue;
            const uid = this.accounts.get(player.id);
            store.record(this.id, player.name, player.massTotal, week, uid && 'pi:' + uid);
        }
    }

    calculateLeaderboard() {
        const topPlayers = this.map.players.getTopPlayers();

        if (this.leaderboard.length !== topPlayers.length) {
            this.leaderboard = topPlayers;
            this.leaderboardChanged = true;
        } else {
            for (let i = 0; i < this.leaderboard.length; i++) {
                if (this.leaderboard[i].id !== topPlayers[i].id) {
                    this.leaderboard = topPlayers;
                    this.leaderboardChanged = true;
                    break;
                }
            }
        }
    }

    gameloop() {
        const config = this.config;
        const map = this.map;
        this.rebalanceBots();
        if (map.players.data.length > 0) {
            this.calculateLeaderboard();
            map.players.shrinkCells(config.massLossRate, config.defaultPlayerMass, config.minMassLoss);
        }

        map.balanceMass(config.foodMass, config.gameMass, config.maxFood, config.maxVirus);
    }

    sendUpdates() {
        this.map.enumerateWhatPlayersSee((playerData, visiblePlayers, visibleFood, visibleMass, visibleViruses) => {
            const socket = this.sockets.get(playerData.id);
            if (!socket) return;
            // A client that is not reading gets no new updates piled up for it.
            if (this.manager.guard.canReceive(socket)) {
                socket.emit('serverTellPlayerMove', playerData, visiblePlayers, visibleFood, visibleMass, visibleViruses);
            }
            if (this.leaderboardChanged) {
                socket.emit('leaderboard', {
                    players: this.map.players.data.length,
                    leaderboard: this.leaderboard
                });
            }
        });

        this.leaderboardChanged = false;
    }
}

module.exports = {
    Arena
};
