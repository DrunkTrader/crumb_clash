// Calls to our own server. Errors carry a message fit to show the player.

const request = async (path, { method = 'GET', body, token } = {}) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    let response;
    try {
        response = await fetch(path, { method, headers, body: body && JSON.stringify(body), cache: 'no-store' });
    } catch (err) {
        throw new Error('Could not reach the server. Check your connection.');
    }
    if (response.status === 204) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.error || 'The server answered with an error (' + response.status + ').');
        error.status = response.status;
        throw error;
    }
    return data;
};

module.exports = request;
