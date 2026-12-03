"use client";
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSitePathname } from '@/hooks/use-site-pathname';
import { useTranslation } from '@/i18n';
import { HEADER_MENU_CONFIG } from '@/data/navigation';

/**
 * Site-wide keyboard navigation.
 *
 * - ← / → cycle through the header sections (Home → Places I visited → Goals →
 *   Posts → Projects → Friends → Architecture, wrapping around).
 * - Any key press switches into "keyboard mode": every visible button and link
 *   gets a small hint badge on its right edge. Typing that hint clicks it.
 *   Section links use their number (1–7); everything else gets letters. Each
 *   number goes to one link only, so when a page links to a section more than
 *   once (the header and the footer), the header's link takes the number and
 *   the others get letters.
 * - Letters are handed out once per page, over every control on it in page
 *   order, not just the ones on screen. So a control keeps its letter however
 *   far you scroll, and coming back to the page gives the same letters again.
 *   Controls that appear later (an opened menu) take letters nobody holds yet.
 * - Moving or clicking the mouse, touching the screen or pressing Esc leaves
 *   keyboard mode.
 * - Post pages opt out entirely: there ← / → mean previous / next post (see
 *   PostNavigation) and no hints are shown, so reading stays undisturbed.
 * - So do the small tools under /projects/tools, so a stray key press can't
 *   navigate away from a recording or an edit in progress.
 */

/** Every navigable section, in header order (the "More" submenu flattened in). */
const SECTIONS: string[] = HEADER_MENU_CONFIG.flatMap((item) => [
  ...(item.path !== '#' ? [item.path] : []),
  ...(item.subMenu?.map((sub) => sub.path) ?? []),
]);

/** Home row first, so the most common hints are the easiest to reach. */
const ALPHABET = 'asdfghjklqwertyuiopzxcvbnm';

const CLICKABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  'summary',
].join(',');

/** The site's navigation menus (header, mobile drawer); their links hold the section numbers. */
const MENU_SELECTOR = '[data-keyboard-nav-menu]';

/** How far the mouse must travel before we assume the user went back to it. */
const MOUSE_EXIT_DISTANCE = 8;

/**
 * Spare letters set aside when a page is labelled, so controls that show up
 * later (an opened menu) can get one without moving anyone else's.
 */
const SPARE_LABELS = 10;

interface Hint {
  el: HTMLElement;
  label: string;
  x: number;
  y: number;
}

const sectionIndexOf = (pathname: string) =>
  SECTIONS.findIndex((path) =>
    path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`)
  );

const isPostPage = (pathname: string) => pathname.startsWith('/posts/');

const isToolPage = (pathname: string) => pathname.startsWith('/projects/tools/');

/** Pages that keep the keyboard to themselves. */
const optsOut = (pathname: string) => isPostPage(pathname) || isToolPage(pathname);

const isTypingTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};

/** Every label `length` letters long, in ALPHABET order. */
const wordsOf = (length: number): string[] =>
  length === 0 ? [''] : wordsOf(length - 1).flatMap((word) => [...ALPHABET].map((c) => word + c));

/**
 * Prefix-free hint labels (Vimium style): as many single letters as possible,
 * the rest two letters long using the remaining letters as prefixes (three
 * and two letters once a page needs more than two-letter labels can give).
 */
const makeLabels = (count: number): string[] => {
  const k = ALPHABET.length;
  if (count <= k) return ALPHABET.slice(0, count).split('');
  let length = 1;
  while (k ** (length + 1) < count) length++;
  const short = wordsOf(length);
  const singles = Math.min(short.length, Math.floor((k ** (length + 1) - count) / (k - 1)));
  const labels = short.slice(0, singles);
  for (const prefix of short.slice(singles)) {
    for (const c of ALPHABET) {
      if (labels.length >= count) return labels;
      labels.push(prefix + c);
    }
  }
  return labels;
};

/** Internal section path an element links to, if any. */
const sectionPathOf = (el: HTMLElement): string | undefined => {
  if (!(el instanceof HTMLAnchorElement)) return undefined;
  const url = new URL(el.href, window.location.href);
  if (url.origin !== window.location.origin || url.hash) return undefined;
  return SECTIONS.includes(url.pathname) ? url.pathname : undefined;
};

/** Laid out and reachable, wherever it is on the page (decides who gets a letter). */
const isRendered = (el: HTMLElement, rect: DOMRect) =>
  rect.width > 0 && rect.height > 0 && !el.closest('[aria-hidden="true"], [inert]');

/** On screen right now and not covered (decides whose badge is shown). */
const isOnScreen = (el: HTMLElement, rect: DOMRect) => {
  if (rect.bottom <= 0 || rect.right <= 0) return false;
  if (rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
  // Skip elements covered by something else (e.g. content under the header).
  const x = Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth - 1);
  const y = Math.min(Math.max(rect.top + rect.height / 2, 0), window.innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  return !!top && (el === top || el.contains(top));
};

/** Where a hint sits for an element: on its right edge, vertically centred. */
const anchorOf = (rect: DOMRect) => ({
  x: Math.min(rect.right, window.innerWidth - 12),
  y: rect.top + rect.height / 2,
});

/** Combined inline opacity of an element and its ancestors (motion animates this). */
const opacityOf = (el: HTMLElement) => {
  let opacity = 1;
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    if (node.style.opacity) opacity *= parseFloat(node.style.opacity);
  }
  return opacity;
};

/**
 * A button that wraps a link usually does nothing itself; the link is the
 * real target, so hint that instead.
 */
const wrapsLink = (el: HTMLElement) =>
  !(el instanceof HTMLAnchorElement) && !!el.querySelector('a[href]');

/** The letters handed out on one page; kept until the page changes. */
interface Labels {
  pathname: string;
  /** Every label this page may use; all of them are prefix-free together. */
  pool: string[];
  byElement: Map<HTMLElement, string>;
}

const emptyLabels = (pathname: string): Labels => ({ pathname, pool: [], byElement: new Map() });

/**
 * Give every lettered control on the page a label that stays put. The first
 * pass labels them all in page order; later passes keep those labels and give
 * newcomers spare ones, relabelling from scratch only when the spares run out.
 */
const assignLetters = (labels: Labels, controls: HTMLElement[]) => {
  for (const el of labels.byElement.keys()) {
    if (!el.isConnected) labels.byElement.delete(el);
  }
  const newcomers = controls.filter((el) => !labels.byElement.has(el));
  if (newcomers.length === 0) return;

  const taken = new Set(labels.byElement.values());
  const spare = labels.pool.filter((label) => !taken.has(label));
  if (newcomers.length <= spare.length) {
    newcomers.forEach((el, i) => labels.byElement.set(el, spare[i]));
    return;
  }

  labels.pool = makeLabels(controls.length + SPARE_LABELS);
  labels.byElement = new Map(controls.map((el, i) => [el, labels.pool[i]]));
};

interface Control {
  el: HTMLElement;
  rect: DOMRect;
  section?: string;
}

/**
 * The link that shows each section's number, so no number appears twice: the
 * one in a site menu if there is one, else the first in page order. Picked
 * over the whole page, like the letters, so it doesn't move while scrolling.
 */
const numberHolders = (controls: Control[]) => {
  const holders = new Map<string, HTMLElement>();
  for (const inMenuOnly of [true, false]) {
    for (const { el, section } of controls) {
      if (!section || holders.has(section)) continue;
      if (inMenuOnly && !el.closest(MENU_SELECTOR)) continue;
      holders.set(section, el);
    }
  }
  return new Map([...holders].map(([section, el]) => [el, String(SECTIONS.indexOf(section) + 1)]));
};

const collectHints = (labels: Labels): Hint[] => {
  const found: Control[] = [];
  document.querySelectorAll<HTMLElement>(CLICKABLE_SELECTOR).forEach((el) => {
    if (el.closest('[data-keyboard-nav-overlay]')) return;
    if (el.getAttribute('href') === '#') return;
    if (wrapsLink(el)) return;
    // Only hint the outermost clickable (e.g. a button wrapped in a link),
    // unless that outer one was skipped in favour of its link.
    const outer = el.parentElement?.closest<HTMLElement>(CLICKABLE_SELECTOR);
    if (outer && !wrapsLink(outer)) return;
    const rect = el.getBoundingClientRect();
    if (!isRendered(el, rect)) return;
    found.push({ el, rect, section: sectionPathOf(el) });
  });

  const numbers = numberHolders(found);
  assignLetters(labels, found.filter((f) => !numbers.has(f.el)).map((f) => f.el));

  return found.flatMap(({ el, rect }) => {
    const label = numbers.get(el) ?? labels.byElement.get(el);
    if (!label || !isOnScreen(el, rect)) return [];
    return [{ el, label, ...anchorOf(rect) }];
  });
};

export function KeyboardNav() {
  const pathname = useSitePathname();
  const router = useRouter();
  const t = useTranslation();
  const [active, setActive] = useState(false);
  const [typed, setTyped] = useState('');
  const [hints, setHints] = useState<Hint[]>([]);

  // Refs so the (once-registered) key handler always sees the latest values.
  const state = useRef({ active, typed, hints, pathname });
  state.current = { active, typed, hints, pathname };
  const mouseOrigin = useRef<{ x: number; y: number } | null>(null);
  const badges = useRef<(HTMLElement | null)[]>([]);
  const labels = useRef<Labels>(emptyLabels(pathname));

  const exit = useCallback(() => {
    setActive(false);
    setTyped('');
    mouseOrigin.current = null;
  }, []);

  const goToSection = useCallback(
    (step: number) => {
      const current = sectionIndexOf(state.current.pathname);
      const from = current === -1 ? (step > 0 ? -1 : 0) : current;
      const target = (from + step + SECTIONS.length) % SECTIONS.length;
      router.push(SECTIONS[target]);
    },
    [router]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTypingTarget(e.target)) return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;

      const { active, typed, hints, pathname } = state.current;
      if (optsOut(pathname)) return;

      if (e.key === 'Escape') {
        if (typed) setTyped('');
        else if (active) exit();
        return;
      }

      if (!active) setActive(true);

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setTyped('');
        goToSection(e.key === 'ArrowRight' ? 1 : -1);
        return;
      }

      if (e.key === 'Backspace' && typed) {
        e.preventDefault();
        setTyped(typed.slice(0, -1));
        return;
      }

      // The press that turns keyboard mode on only reveals the hints.
      if (!active || e.key.length !== 1) return;

      const next = typed + e.key.toLowerCase();
      const matches = hints.filter((h) => h.label.startsWith(next));
      if (matches.length === 0) return;
      e.preventDefault();

      const exact = matches.find((h) => h.label === next);
      if (exact) {
        setTyped('');
        exact.el.focus({ preventScroll: true });
        exact.el.click();
      } else {
        setTyped(next);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!state.current.active) return;
      const origin = mouseOrigin.current;
      if (!origin) {
        mouseOrigin.current = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > MOUSE_EXIT_DISTANCE) exit();
    };

    const onPointerDown = () => {
      if (state.current.active) exit();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mousedown', onPointerDown, { passive: true });
    window.addEventListener('touchstart', onPointerDown, { passive: true });
    // Lets E2E tests wait until the hotkeys are live.
    document.documentElement.dataset.keyboardNav = 'ready';
    return () => {
      delete document.documentElement.dataset.keyboardNav;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('touchstart', onPointerDown);
    };
  }, [exit, goToSection]);

  // Leave keyboard mode when opening a post (e.g. by its hint from /posts) or a tool.
  useEffect(() => {
    if (optsOut(pathname)) exit();
  }, [pathname, exit]);

  // While in keyboard mode, keep the hints in sync with the page.
  useEffect(() => {
    if (!active) {
      setHints([]);
      return;
    }

    if (labels.current.pathname !== pathname) labels.current = emptyLabels(pathname);

    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setHints(collectHints(labels.current)));
    };
    const refreshSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 100);
    };

    refresh();
    // Entry animations move things around right after a route change.
    const settle = setTimeout(refresh, 600);
    const observer = new MutationObserver(refreshSoon);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    window.addEventListener('scroll', refresh, { passive: true, capture: true });
    window.addEventListener('resize', refresh);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      clearTimeout(settle);
      observer.disconnect();
      window.removeEventListener('scroll', refresh, { capture: true });
      window.removeEventListener('resize', refresh);
    };
  }, [active, pathname]);

  // Glue each badge to its element every frame, so it follows hover, entry and
  // layout animations. Styles are written directly to avoid re-rendering.
  useEffect(() => {
    if (!active || hints.length === 0) return;
    let frame = 0;
    const track = () => {
      hints.forEach((hint, i) => {
        const badge = badges.current[i];
        if (!badge) return;
        const rect = hint.el.getBoundingClientRect();
        const { x, y } = anchorOf(rect);
        badge.style.left = `${x}px`;
        badge.style.top = `${y}px`;
        badge.style.opacity = rect.width && rect.height ? String(opacityOf(hint.el)) : '0';
      });
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [active, hints]);

  if (!active) return null;

  return (
    <div
      data-keyboard-nav-overlay
      aria-hidden="true"
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: 1000 }}
    >
      {hints.map((hint, i) => {
        if (!hint.label.startsWith(typed)) return null;
        return (
          <kbd
            key={i}
            ref={(node) => {
              badges.current[i] = node;
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md border border-zinc-900/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase leading-none text-white shadow-md dark:border-white/20 dark:bg-white dark:text-zinc-900"
            style={{ left: hint.x, top: hint.y }}
          >
            <span className="opacity-40">{hint.label.slice(0, typed.length)}</span>
            {hint.label.slice(typed.length)}
          </kbd>
        );
      })}

      <div className="absolute bottom-4 left-1/2 hidden sm:flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full border border-zinc-900/10 bg-white/90 px-4 py-2 text-xs text-zinc-600 shadow-lg backdrop-blur-md dark:border-white/10 dark:bg-zinc-900/90 dark:text-zinc-300">
        <span>
          <kbd className="font-mono font-semibold">← →</kbd> {t('hotkeys.switchSection')}
        </span>
        <span className="opacity-40">·</span>
        <span>{t('hotkeys.pressToClick')}</span>
        <span className="opacity-40">·</span>
        <span>
          <kbd className="font-mono font-semibold">Esc</kbd> {t('hotkeys.exit')}
        </span>
      </div>
    </div>
  );
}
