const global = require('./global');

// Applies a settings checkbox now and every time it changes.
const bind = (id, apply) => {
    const box = document.getElementById(id);
    box.addEventListener('change', () => apply(box.checked));
    apply(box.checked);
};

bind('visBord', (on) => { global.borderDraw = on; });
bind('showMass', (on) => { global.toggleMassState = on ? 1 : 0; });
bind('continuity', (on) => { global.continuity = on; });
bind('darkMode', (on) => { global.darkField = on; });
