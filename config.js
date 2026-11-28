module.exports = {
    host: "0.0.0.0",
    port: 3000,
    foodMass: 1,
    fireFood: 20,
    limitSplit: 16,
    defaultPlayerMass: 10,
	virus: {
        fill: "#33ff33",
        stroke: "#19D119",
        strokeWidth: 20,
        defaultMass: {
            from: 100,
            to: 150
        },
        splitMass: 180,
        uniformDisposition: false,
	},
    gameWidth: 5000,
    gameHeight: 5000,
    gameMass: 20000,
    maxFood: 1000,
    maxVirus: 50,
    slowBase: 4.5,
    networkUpdateFactor: 40,
    maxHeartbeatInterval: 5000,
    // A player whose steering has not changed for this long is removed.
    maxIdleMs: Number(process.env.IDLE_LIMIT_MS) || 2 * 60 * 1000,
    // Price of a private arena, in Pi.
    arenaFee: 0.5,
    // Sign-ins one address may attempt at once; after that one every 5 s.
    signInBurst: Number(process.env.SIGN_IN_BURST) || 20,
    foodUniformDisposition: true,
    newPlayerInitialPosition: "farthest",
    massLossRate: 1,
    minMassLoss: 50,
    // Limits on what a client may ask for.
    maxNameLength: 25,
    maxTarget: 1e7,
    screen: {
        minWidth: 200,
        maxWidth: 2560,
        minHeight: 200,
        maxHeight: 1600,
        defaultWidth: 1280,
        defaultHeight: 720
    },
    // Protection against overload and abuse (src/server/lib/limits.js).
    limits: {
        // Process-wide: connections, and living human players in all arenas.
        maxConnections: 200,
        maxPlayers: 100,
        // Living human players in one arena.
        maxPlayersPerArena: 60,
        // Arenas with their loops running, the public one included.
        maxActiveArenas: 30,
        maxPrivateArenas: 1000,
        // Per client address; people behind one router share it. Living human
        // players, and different private arenas they are playing in.
        maxPlayersPerAddress: Number(process.env.MAX_PLAYERS_PER_ADDRESS) || 10,
        maxArenasPerAddress: Number(process.env.MAX_ARENAS_PER_ADDRESS) || 3,
        // A dev arena not played in for this long is removed.
        unusedArenaTtlMs: Number(process.env.UNUSED_ARENA_TTL_MS) || 60 * 60 * 1000,
        joinTimeoutMs: 10000,
        // Per connection. The real client sends one message per animation frame.
        messagesPerSecond: 500,
        messageBurst: 3000,
        // 'respawn' and 'gotit' together.
        joinsPerSecond: 2,
        joinBurst: 10,
        // Outgoing backlog: skip world updates, then drop.
        congestedQueueLength: 4,
        stallTimeoutMs: 10000,
        maxQueueLength: 64,
        maxBufferedBytes: 2 * 1024 * 1024,
        logIntervalMs: 10000
    },
    // true only behind one reverse proxy that appends to X-Forwarded-For.
    // Production refuses to start unless TRUST_PROXY is 'true' or 'false'.
    trustProxy: process.env.TRUST_PROXY === 'true',
    bots: {
        // A running arena is filled up to this many; each human replaces one bot.
        // BOTS=0 turns them off.
        count: process.env.BOTS === undefined ? 8 : Number(process.env.BOTS) || 0,
        thinkMs: 150,
        sight: 600,
        // Above this a bot stops hunting and feeding.
        maxMass: 300
    },
    // Weekly board: entries returned, entries stored and weeks kept, per arena.
    leaderboard: {
        shown: 10,
        keepPerWeek: 100,
        weeksKept: 2
    },
    dataFile: require('path').join(process.env.DATA_DIR || require('path').join(__dirname, 'data'), 'store.json'),
    saveIntervalMs: 2000
};
