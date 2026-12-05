/**
 * Every tab group has its own `index` screen, so all of them share the path "/".
 * An `anchor` (or `initialRouteName`) on a tab stack makes Expo Router rank that
 * tab's index first for "/", and the app then cold-starts on that tab instead
 * of Home. So cross-tab links open the tab's list first and push the child
 * screen once that stack exists. That keeps a Back button and lets a second
 * tab tap return to the list.
 */
type TabRouter = {
  navigate: (href: any) => void;
  push: (href: any) => void;
};

const TAB_CHILD = /^\/\(app\)\/(\([a-z]+\))\/[^?/]+/;

/** Returns the tab root ("/(app)/(lists)") for a child screen href, or null. */
export function tabRootFor(href: string): string | null {
  const match = TAB_CHILD.exec(href);
  return match ? `/(app)/${match[1]}` : null;
}

/** Opens `href`, putting its tab's list underneath when it is a child screen. */
export function openInTab(
  router: TabRouter,
  href: string,
  // The tab's stack mounts on the next render; pushing before that drops the list.
  schedule: (fn: () => void) => void = (fn) => setTimeout(fn, 0),
): void {
  const root = tabRootFor(href);
  if (!root) {
    router.push(href);
    return;
  }
  router.navigate(root);
  schedule(() => router.push(href));
}
