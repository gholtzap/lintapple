import type { JSHandle, Page } from 'playwright';
import type { PageCheckOptions } from './types.js';

export function validateScope(scope: unknown): asserts scope is PageCheckOptions['scope'] {
  if (scope !== undefined && (!Array.isArray(scope) || !scope.length ||
      [...scope].some((selector: unknown) => typeof selector !== 'string' || !selector.trim())))
    throw new Error('Page scope must be a nonempty list of CSS selectors.');
}

export function validateIdentityAttribute(attribute: unknown): asserts attribute is PageCheckOptions['identityAttribute'] {
  if (attribute !== undefined && (typeof attribute !== 'string' || !/^data-[a-z][a-z0-9_-]*$/.test(attribute)))
    throw new Error('The identity attribute must be a lowercase data attribute.');
}

// The returned functions run in the document. The map stays in the browser handle.
export function createElementIdentity(attribute?: PageCheckOptions['identityAttribute']) {
  const attributes = attribute ? [attribute, 'id'] : ['id'];
  const key = (element: Element): string | undefined => {
    const root = element.getRootNode();
    if (!element.isConnected || !(root instanceof Document || root instanceof ShadowRoot)) return;
    for (const attribute of attributes) {
      const value = element.getAttribute(attribute);
      if (!value?.trim()) continue;
      const selector = `[${attribute}=${CSS.escape(value)}]`;
      const matches = root.querySelectorAll(selector);
      if (matches.length !== 1 || matches[0] !== element) continue;
      if (root instanceof Document) return selector;
      const host = key(root.host);
      if (host) return `${host} >> ${selector}`;
    }
  };
  const targets = new Map<string, Element | undefined>();
  const uniqueTarget = (selector: string) => {
    const matches = document.querySelectorAll(selector);
    return matches.length === 1 ? matches[0] : undefined;
  };
  return {
    key,
    track(selector: string) { targets.set(selector, uniqueTarget(selector)); },
    currentKey(selector: string) {
      const element = uniqueTarget(selector);
      if (element && (!targets.has(selector) || targets.get(selector) === element)) return key(element);
    },
  };
}

export function trackInteractionIdentity(page: Page, attribute: NonNullable<PageCheckOptions['identityAttribute']>) {
  let handle: Promise<JSHandle<ReturnType<typeof createElementIdentity>>> | undefined;
  const tracked = new Map<string, number>();
  let documentNumber = 0, handleDocument = -1;
  const navigated = (frame: ReturnType<Page['mainFrame']>) => { if (frame === page.mainFrame()) documentNumber++; };
  page.on('framenavigated', navigated);
  const identity = () => {
    if (!handle || handleDocument !== documentNumber) {
      const prior = handle;
      handleDocument = documentNumber;
      handle = (async () => {
        if (prior) await (await prior).dispose();
        return page.evaluateHandle<ReturnType<typeof createElementIdentity>>(`(${createElementIdentity.toString()})(${JSON.stringify(attribute)})`);
      })();
    }
    return handle;
  };
  return {
    async track(selector: string) {
      const keys = await identity();
      await keys.evaluate((keys, selector) => keys.track(selector), selector);
      tracked.set(selector, handleDocument);
    },
    async key(selector: string) {
      const prior = tracked.get(selector);
      if (prior !== undefined && prior !== documentNumber) return;
      const keys = await identity();
      if (prior !== undefined && prior !== handleDocument) return;
      return keys.evaluate((keys, selector) => keys.currentKey(selector), selector);
    },
    async dispose() {
      page.off('framenavigated', navigated);
      await handle?.then(value => value.dispose(), () => {});
    },
  };
}
