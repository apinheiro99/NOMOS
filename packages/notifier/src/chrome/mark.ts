/* eslint-disable @typescript-eslint/no-explicit-any */
// Injected into the selected tab: shows a "monitored" indicator (🔔 favicon).
// Idempotent and self-contained. on=false restores the original favicon/title.
export function pageMark(on: boolean) {
  const ICON = 'data:image/svg+xml,' + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><text x='16' y='26' font-size='26' text-anchor='middle'>🔔</text></svg>");
  const S = (window as any).__nomosMark || ((window as any).__nomosMark = { on: false, origHref: null as string | null });
  const iconLinks = () => [...document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']")];

  const apply = () => {
    if (!S.on) return;
    let links = iconLinks();
    if (S.origHref === null) S.origHref = links.find((l) => l.href !== ICON)?.href ?? '';
    if (!links.length) {
      const l = document.createElement('link');
      l.rel = 'icon';
      document.head.appendChild(l);
      links = [l];
    }
    for (const l of links) {
      if (l.getAttribute('href') !== ICON) { l.removeAttribute('sizes'); l.type = 'image/svg+xml'; l.href = ICON; }
    }
  };

  if (on) {
    // No MutationObserver: if the page re-sets its own icon, an observer here would ping-pong with it and freeze the tab.
    // The mark is re-applied by the extension on every poll cycle instead.
    S.on = true;
    apply();
    return { action: 'on', icons: iconLinks().length };
  } else {
    // OFF: always remove our bell, even if this page lost its in-memory state (does not depend on S.on).
    S.on = false;
    // Chrome keeps showing the last favicon until another icon is set, so removing our <link> is not enough:
    // always leave a real icon link behind (the original if we saw it, else the site's /favicon.ico).
    const fallback = S.origHref || '/favicon.ico';
    let restored = 0, created = 0;
    const links = iconLinks();
    for (const l of links) {
      if (l.getAttribute('href') === ICON) { l.removeAttribute('type'); l.href = fallback; restored++; }
    }
    if (!iconLinks().length) {
      const l = document.createElement('link');
      l.rel = 'icon';
      l.href = fallback;
      document.head.appendChild(l);
      created++;
    }
    S.origHref = null;
    return { action: 'off', icons: links.length, restored, created };
  }
}

