// Explicit listeners replace the source mockup's executable HTML attributes.
// Actions are deliberately enumerated: never evaluate markup as JavaScript.
export function bindSourceEvents(ui: Record<string, any>) {
  const bound = new WeakMap<Element, Set<string>>();
  const attributes = ['click', 'submit', 'input', 'change', 'error'] as const;
  function bind(element: Element) {
    for (const type of attributes) {
      const action = element.getAttribute(`data-source-${type}`);
      if (!action) continue;
      let types = bound.get(element);
      if (!types) { types = new Set(); bound.set(element, types); }
      if (types.has(type)) continue;
      types.add(type);
      element.addEventListener(type, event => {
        const target = element as HTMLElement;
        const value = target.dataset.sourceValue || '';
        if (target.dataset.sourceStop === 'true') event.stopPropagation();
        if (type === 'submit') {
          event.preventDefault();
          if (action === 'login') ui.handlePlatformLogin(event);
          else if (action === 'register') ui.handlePlatformRegister(event);
          else if (action === 'search') ui.handleSearchSubmit(target.querySelector<HTMLInputElement>('.search-input')?.value || '');
          return;
        }
        if (type === 'input' && action === 'log-search') { ui.handleLogSearch((target as HTMLInputElement).value); return; }
        if (type === 'change' && action === 'avatar-file') { ui.handleAvatarFileSelect(target); return; }
        if (type === 'error' && action === 'vehicle-fallback') {
          target.style.display = 'none';
          if (target.nextElementSibling instanceof HTMLElement) target.nextElementSibling.style.display = 'flex';
          return;
        }
        if (type !== 'click') return;
        if (target.dataset.sourceCloseTicket === 'true') ui.closeTicketModal();
        switch (action) {
          case 'stop': event.stopPropagation(); break;
          case 'driver-profile': ui.showDriverProfileModal(value); break;
          case 'close-ticket': ui.closeTicketModal(); break;
          case 'download-ticket': ui.toast('Digital ticket downloaded', 'success'); break;
          case 'copy-ticket': ui.toast('Ticket link copied to clipboard', 'info'); break;
          case 'tracking': ui.loadTracking(); break;
          case 'book': ui.navigate('book'); break;
          case 'ticket-details': ui.showTicketDetailsModal(value); break;
          case 'avatar-file': document.getElementById('profile-file-input')?.click(); break;
          case 'avatar-preset':
            if (['assets/christo-avatar.jpg', 'assets/sam-mcalen.png', 'assets/peebee-logo.svg'].includes(value)) ui.setAvatarPreset(value);
            break;
          case 'search': ui.handleSearchSubmit(value); break;
        }
      });
    }
  }
  function scan(root: Node) {
    if (!(root instanceof Element)) return;
    bind(root);
    root.querySelectorAll('[data-source-click], [data-source-submit], [data-source-input], [data-source-change], [data-source-error]').forEach(bind);
  }
  scan(document.documentElement);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) scan(node);
  }).observe(document.documentElement, { childList: true, subtree: true });
}
