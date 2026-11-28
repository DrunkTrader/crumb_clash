// An arena's invite card: crest, name, link, copy, and the phone's share sheet
// where there is one.

const lettering = require('./lettering');
const scenery = require('./scenery');

const element = (tag, props) => Object.assign(document.createElement(tag), props);

const button = (text, onclick) => {
    const result = element('button', { type: 'button', onclick });
    lettering.setText(result, text);
    return result;
};

// `arena`: id and name. `path` is the arena's address on this site.
const renderShare = (container, path, { id, name }) => {
    const url = window.location.origin + path;
    const ticket = element('div', { className: 'ticket' });
    const title = element('p', { className: 'ticket-name', textContent: name });
    const kind = element('p', { className: 'hint', textContent: 'This crest marks the arena. Same link, same crest.' });
    const words = element('div', {});
    words.append(title, kind);
    ticket.append(scenery.crest(id, 4, 'Crest of ' + name), words);

    const link = element('input', { type: 'text', readOnly: true, value: url });
    link.setAttribute('aria-label', 'Arena link');
    link.onfocus = () => link.select();
    const status = element('p', { className: 'hint' });
    status.setAttribute('role', 'status');
    let copy = null;
    const done = () => {
        status.textContent = 'Link copied. Paste it into your group chat.';
        lettering.setText(copy, 'Copied!');
        setTimeout(() => lettering.setText(copy, 'Copy link'), 2500);
    };
    // The clipboard is often blocked inside frames, so there are two fallbacks.
    const copyByHand = () => {
        link.focus();
        link.select();
        link.setSelectionRange(0, url.length);
        let copied = false;
        try {
            copied = document.execCommand('copy');
        } catch (err) {
            // not supported
        }
        if (copied) done();
        else status.textContent = 'Press and hold the link above to copy it.';
    };
    copy = button('Copy link', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, copyByHand);
        else copyByHand();
    });
    copy.classList.add('accent');
    const row = element('div', { className: 'share-row' });
    row.append(link, copy);
    if (navigator.share) {
        row.append(button('Share', () => navigator.share({ title: 'Crumb Clash', url }).catch(() => {})));
    }
    container.replaceChildren(ticket, row, status);
};

module.exports = renderShare;
