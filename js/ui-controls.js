/*
 * ui-controls.js — shared accessible icon buttons, hover/focus tooltips and native
 * popover menus for the compact workspace chrome. Owns no project state.
 */
const UiControls = (function () {
  'use strict';
  let installed = false, tooltip, tipOwner;
  function span(cls, text) {
    const node = document.createElement('span'); node.className = cls;
    node.textContent = text; return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    if (!Object.hasOwn(UiIconPaths, name)) throw new Error('Unknown UI icon: ' + name);
    svg.innerHTML = UiIconPaths[name]; // fixed local artwork only, never user content
    return svg;
  }
  function setValue(node, value) {
    let target = node.querySelector('.ui-value');
    if (!target) { target = span('ui-value', ''); node.append(target); }
    target.textContent = value == null ? '' : String(value);
    target.hidden = !target.textContent;
  }
  function decorate(node, name, label) {
    node.classList.add('ui-icon'); node.setAttribute('aria-label', label);
    node.dataset.uiTip = label;
    node.replaceChildren(...(name ? [icon(name)] : []), span('ui-caption', label));
    return node;
  }
  function button({ id, icon: name, label, onClick, pressed, disabled = false }) {
    const node = document.createElement('button'); node.type = 'button';
    if (id) node.id = id;
    decorate(node, name, label); node.disabled = disabled;
    if (pressed != null) node.setAttribute('aria-pressed', String(pressed));
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }
  function place(panel) {
    const trigger = document.getElementById(panel.dataset.trigger);
    if (!trigger || !panel.matches(':popover-open')) return;
    panel.style.maxHeight = '';   // measure the panel at its own height first
    const a = trigger.getBoundingClientRect(), b = panel.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left, innerWidth - b.width - 8));
    const below = innerHeight - 8 - (a.bottom + 6), above = a.top - 6 - 8;
    let top;
    if (b.height <= below) top = a.bottom + 6;
    else if (b.height <= above) top = a.top - b.height - 6;
    else {
      // Taller than the room on either side: stay beside the trigger on the roomier side
      // and scroll inside, rather than sliding over the trigger and the controls around it.
      const room = Math.max(below, above);
      panel.style.maxHeight = room + 'px';
      top = below >= above ? a.bottom + 6 : a.top - 6 - room;
    }
    panel.style.left = left + 'px'; panel.style.top = top + 'px';
  }
  function popup(id, label, name, nodes, text = false) {
    const root = document.createElement('div'); root.className = 'ui-menu';
    const trigger = button({ id: id + '-trigger', icon: name, label });
    if (text) trigger.classList.add('ui-text-trigger');
    const panel = document.createElement('div'); panel.id = id;
    panel.className = 'ui-popup'; panel.setAttribute('popover', 'auto');
    panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', label);
    panel.dataset.trigger = trigger.id;
    panel.append(...nodes);
    trigger.setAttribute('popovertarget', id);
    trigger.setAttribute('aria-controls', id); trigger.setAttribute('aria-expanded', 'false');
    // Chromium queues `toggle` after the popover has already opened or closed;
    // `beforetoggle` runs synchronously, so aria-expanded never lags the panel.
    panel.addEventListener('beforetoggle', (event) => {
      trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
    });
    panel.addEventListener('toggle', (event) => {
      trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
      if (event.newState === 'open') { hideTip(); place(panel); }
    });
    root.append(trigger, panel);
    return { root, trigger, panel };
  }
  function closeAll(scope = document) {
    scope.querySelectorAll('.ui-popup:popover-open').forEach((panel) => panel.hidePopover());
    hideTip();
  }
  function hideTip() {
    if (tooltip) tooltip.hidden = true;
    if (tipOwner) tipOwner.removeAttribute('aria-describedby');
    tipOwner = null;
  }
  function showTip(node) {
    hideTip();
    if (!node || !node.dataset.uiTip || !tooltip) return;
    tipOwner = node; tooltip.textContent = node.dataset.uiTip; tooltip.hidden = false;
    node.setAttribute('aria-describedby', tooltip.id);
    const a = node.getBoundingClientRect(), b = tooltip.getBoundingClientRect();
    tooltip.style.left = Math.max(8, Math.min(a.left, innerWidth - b.width - 8)) + 'px';
    tooltip.style.top = Math.max(8, Math.min(a.bottom + 6, innerHeight - b.height - 8)) + 'px';
  }
  function install() {
    if (installed) return; installed = true;
    tooltip = document.createElement('div'); tooltip.id = 'ui-tooltip';
    tooltip.setAttribute('role', 'tooltip'); tooltip.hidden = true; document.body.append(tooltip);
    document.addEventListener('pointerover', (e) => showTip(e.target.closest?.('[data-ui-tip]')));
    document.addEventListener('pointerout', (e) => {
      if (!tipOwner || !tipOwner.contains(e.relatedTarget)) hideTip();
    });
    document.addEventListener('focusin', (e) => showTip(e.target.closest?.('[data-ui-tip]')));
    document.addEventListener('focusout', hideTip);
    document.addEventListener('click', hideTip);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
    window.addEventListener('resize', () => {
      hideTip(); document.querySelectorAll('.ui-popup:popover-open').forEach(place);
    });
    document.addEventListener('scroll', (e) => {
      if (!e.target.closest?.('.ui-popup')) closeAll();
    }, true);
  }
  function setLabels(on) {
    document.body.classList.toggle('ui-labels', on);
    const button = document.getElementById('ui-labels');
    if (button) button.setAttribute('aria-pressed', String(on));
  }
  return { icon, button, decorate, setValue, popup, install, closeAll, setLabels };
}());
