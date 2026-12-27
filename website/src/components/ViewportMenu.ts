const menus = () => Array.from(document.querySelectorAll<HTMLDetailsElement>('details[data-viewport-menu]'));
const panelFor = (menu: HTMLDetailsElement) => menu.querySelector<HTMLElement>('[data-menu-panel]');
const triggerFor = (menu: HTMLDetailsElement) => menu.querySelector<HTMLElement>('summary');

function hide(menu: HTMLDetailsElement) {
  const panel = panelFor(menu);
  if (panel?.matches(':popover-open')) panel.hidePopover();
  menu.open = false;
}

function place(menu: HTMLDetailsElement) {
  const panel = panelFor(menu);
  const trigger = triggerFor(menu);
  if (!panel || !trigger || !menu.open) return;
  const anchor = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + 8;
  const top = (viewport?.offsetTop ?? 0) + 8;
  const right = left + (viewport?.width ?? innerWidth) - 16;
  const bottom = top + (viewport?.height ?? innerHeight) - 16;
  if (anchor.width === 0 || anchor.bottom <= top || anchor.top >= bottom) {
    hide(menu);
    return;
  }
  if (typeof panel.showPopover === 'function' && !panel.matches(':popover-open')) {
    panel.showPopover();
  }
  panel.style.maxHeight = 'none';
  panel.style.maxWidth = Math.max(0, right - left) + 'px';
  const naturalHeight = panel.scrollHeight + 2;
  const below = Math.max(0, bottom - anchor.bottom - 6);
  const above = Math.max(0, anchor.top - top - 6);
  const upward = naturalHeight > below && above > below;
  const available = upward ? above : below;
  const height = Math.min(naturalHeight, available);
  panel.style.maxHeight = height + 'px';
  const width = panel.getBoundingClientRect().width;
  panel.style.left = Math.max(left, Math.min(anchor.right - width, right - width)) + 'px';
  panel.style.top = (upward ? anchor.top - 6 - height : anchor.bottom + 6) + 'px';
  menu.dataset.direction = upward ? 'up' : 'down';
}

export function initViewportMenus() {
  for (const menu of menus()) {
    if (menu.dataset.menuReady) continue;
    const panel = panelFor(menu);
    if (!panel) continue;
    menu.dataset.menuReady = 'true';
    if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
    menu.addEventListener('toggle', () => {
      if (menu.open) {
        for (const other of menus()) if (other !== menu) hide(other);
        place(menu);
      } else if (panel.matches(':popover-open')) {
        panel.hidePopover();
      }
    });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        event.preventDefault();
        event.stopPropagation();
        hide(menu);
        triggerFor(menu)?.focus({ preventScroll: true });
      }
    });
  }
  if (document.documentElement.dataset.viewportMenusReady) return;
  document.documentElement.dataset.viewportMenusReady = 'true';
  document.addEventListener('pointerdown', event => {
    if (!(event.target instanceof Node)) return;
    for (const menu of menus()) if (!menu.contains(event.target)) hide(menu);
  });
  const update = (event?: Event) => {
    for (const menu of menus()) {
      if (!menu.open) continue;
      if (event?.target instanceof Node && panelFor(menu)?.contains(event.target)) continue;
      place(menu);
    }
  };
  window.addEventListener('resize', update);
  window.addEventListener('scroll', update, { capture: true, passive: true });
  window.visualViewport?.addEventListener('resize', update);
  window.visualViewport?.addEventListener('scroll', update);
}
