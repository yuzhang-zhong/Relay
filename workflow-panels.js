(() => {
  'use strict';
  const host = document.getElementById('relay-side-panel');
  const content = host.querySelector('.relay-panel-content');
  const heading = document.getElementById('relay-panel-heading');
  const back = document.getElementById('relay-panel-back');
  const dismiss = document.getElementById('relay-panel-close');
  const pages = [];
  const current = () => pages.at(-1)?.dialog ?? null;
  const notify = (dialog, name) => dialog.dispatchEvent(new Event('relay-panel-' + name));
  heading.tabIndex = -1;

  function namedHeading(dialog) {
    const label = dialog.getAttribute('aria-labelledby');
    return (label && dialog.querySelector('#' + CSS.escape(label))) || dialog.querySelector('h2');
  }

  function syncHeading() {
    const dialog = current();
    if (!dialog) return;
    const chat = dialog.matches('.wf-task-panel, .wf-person-chat');
    host.toggleAttribute('data-chat', chat);
    const source = namedHeading(dialog);
    if (source) source.classList.toggle('relay-panel-heading-source', !chat);
    const name = source?.textContent.trim() || dialog.getAttribute('aria-label') || '详情';
    if (heading.textContent !== name) heading.textContent = name;
  }

  const titles = new MutationObserver(syncHeading);

  function focusIfVisible(target) {
    if (!target?.isConnected || !target.getClientRects().length || target.disabled) return false;
    target.focus({preventScroll:true});
    return document.activeElement === target;
  }

  function present(entry, resume) {
    const dialog = entry.dialog;
    if (dialog.parentNode !== content) content.append(dialog);
    host.hidden = false;
    document.body.classList.add('agent-panel-open');
    back.hidden = pages.length < 2;
    host.toggleAttribute('data-nested', !back.hidden);
    dialog.setAttribute('aria-modal', 'false');
    dialog.setAttribute('open', '');
    syncHeading();
    document.dispatchEvent(new Event('relay-panel-change'));
    titles.disconnect();
    titles.observe(dialog, {childList:true, characterData:true, subtree:true});
    if (resume) {
      notify(dialog, 'resume');
      dialog.scrollTop = entry.scroll;
      if (focusIfVisible(entry.focus)) return;
    }
    if (host.hasAttribute('data-chat')) {
      const title = namedHeading(dialog);
      if (title) title.tabIndex = -1;
      if (focusIfVisible(title)) return;
    }
    focusIfVisible(heading);
  }

  function suspend(entry) {
    const dialog = entry.dialog;
    entry.focus = dialog.contains(document.activeElement) ? document.activeElement : null;
    entry.scroll = dialog.scrollTop;
    notify(dialog, 'suspend');
    dialog.removeAttribute('open');
  }

  // Parked pages keep their live DOM. A permanent dismissal also notifies form
  // owners that use the ordinary dialog close event for cleanup.
  function discard(entry, alreadyClosed = false) {
    notify(entry.dialog, 'dismiss');
    if (!alreadyClosed) {
      entry.dialog.removeAttribute('open');
      entry.dialog.dispatchEvent(new Event('close'));
    }
  }

  function hide(trigger) {
    titles.disconnect();
    host.hidden = true;
    document.body.classList.remove('agent-panel-open');
    document.dispatchEvent(new Event('relay-panel-change'));
    if (!focusIfVisible(trigger)) focusIfVisible(document.getElementById('project-title'));
  }

  function clear() {
    if (!pages.length) return;
    const trigger = pages[0].trigger;
    while (pages.length) discard(pages.pop());
    hide(trigger);
  }

  function close(dialog = current(), alreadyClosed = false) {
    if (!dialog || dialog !== current()) return;
    const entry = pages.pop();
    discard(entry, alreadyClosed);
    if (pages.length) present(pages.at(-1), true);
    else hide(entry.trigger);
  }

  function open(dialog, {parent} = {}) {
    const oldRoot = pages[0];
    let trigger = document.activeElement;
    if (oldRoot && host.contains(trigger)) trigger = oldRoot.trigger;
    const parentIndex = pages.findIndex(entry => entry.dialog === parent);
    const existingIndex = pages.findIndex(entry => entry.dialog === dialog);
    if (existingIndex >= 0) {
      while (current() !== dialog) discard(pages.pop());
      // A click on the board starts a fresh path even if this page was a child.
      if (parentIndex < 0 && pages.length > 1) {
        const entry = pages.pop();
        while (pages.length) discard(pages.pop());
        entry.trigger = trigger;
        pages.push(entry);
      }
      if (!dialog.open) present(pages.at(-1), true);
      else {
        back.hidden = pages.length < 2;
        host.toggleAttribute('data-nested', !back.hidden);
        syncHeading();
      }
      return;
    }
    if (parentIndex >= 0) {
      while (pages.length > parentIndex + 1) discard(pages.pop());
      if (parent.open) suspend(pages[parentIndex]);
    } else {
      while (pages.length) discard(pages.pop());
    }
    const entry = {dialog, trigger, focus:null, scroll:0};
    pages.push(entry);
    present(entry, false);
  }

  back.addEventListener('click', () => close());
  dismiss.addEventListener('click', clear);
  content.addEventListener('close', event => {
    if (event.target === current() && !event.target.open) close(event.target, true);
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !current() || document.body.classList.contains('dragging')) return;
    event.preventDefault();
    close();
  });

  window.RelayPanels = {open, close, clear, get current() { return current(); }};
})();
