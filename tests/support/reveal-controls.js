// Open the popup a control sits in before a suite locates it. Reacquire after each
// activation: opening a popup can redraw its contents.
const J = JSON.stringify;
async function revealControls(win, selector) {
  const run = (source) => win.webContents.executeJavaScript(source, true);
  for (let count = 0; count < 8; count++) {
    const action = await run(`(() => {
      const node = document.querySelector(${J(selector)});
      if (!node) throw Error('Missing reveal target: ' + ${J(selector)});
      const parents = []; for (let p = node.parentElement; p; p = p.parentElement) parents.unshift(p);
      for (const p of parents) {
        if (p.matches('.ui-popup') && !p.matches(':popover-open')) return '#' + CSS.escape(p.dataset.trigger);
      }
      return null;
    })()`);
    if (!action) return;
    const point = await run(`(() => {
      const n = document.querySelector(${J(action)});
      if (!n?.checkVisibility() || n.disabled) throw Error('Unusable reveal action: ' + ${J(action)});
      n.scrollIntoView({ block:'nearest', inline:'nearest' });
      const r = n.getBoundingClientRect(); return { x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2) };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button:'left', clickCount:1, ...point });
    }
    // Popover placement is delivered with rendering in hidden Electron windows.
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  }
  throw Error('Reveal did not settle: ' + selector);
}
module.exports = { revealControls };
