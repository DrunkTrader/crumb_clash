'use strict';

// Decides from the environment how Pi is reached. The API key stays inside the
// client made here.

const {createPiClient, DEFAULT_BASE} = require('./pi-client');
const {createMockPi} = require('./mock-pi');

// The mock and the dev arena route are off unless asked for, and never on in production.
const devRoutesAllowed = (env) => env.DEV_MOCK_PI === 'true' &&
    String(env.NODE_ENV || '').trim().toLowerCase() !== 'production';

// mode 'mock': fake sign-in and payments. 'pi': the real thing.
// 'off': no key, so no sign-in and no hosting; guests can still play.
const piSetup = (env, log = console.log) => {
    const sandbox = env.PI_SANDBOX !== 'false';
    if (devRoutesAllowed(env)) {
        log('[WARN] DEV_MOCK_PI is on: sign-in and payments are fake. Never use this on a public host.');
        return {mode: 'mock', client: createMockPi(), sandbox};
    }
    if (env.DEV_MOCK_PI === 'true') log('[WARN] DEV_MOCK_PI is ignored because NODE_ENV is production.');
    const apiKey = (env.PI_API_KEY || '').trim();
    if (!apiKey) {
        log('[INFO] PI_API_KEY is not set: Pi sign-in and arena hosting are disabled.');
        return {mode: 'off', client: null, sandbox};
    }
    const baseUrl = env.PI_API_BASE || DEFAULT_BASE;
    if (baseUrl !== DEFAULT_BASE) log('[WARN] PI_API_BASE overrides the Pi API address: ' + baseUrl);
    return {mode: 'pi', client: createPiClient({baseUrl, apiKey}), sandbox};
};

module.exports = {
    piSetup,
    devRoutesAllowed
};
