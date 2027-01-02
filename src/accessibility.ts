import type { AccessibilityInput, AccessibilityCoverage, RuleId } from './types.js';
// Runs in the browser with the same scope and report helpers as the layout audit.
export async function auditAccessibility({ elements: checkedElements, controls: checkedControls, visible, hasVisibleContent, parent, descendants, generatedTextStyles, openModals, guardsFocus, add, engine }: AccessibilityInput): Promise<AccessibilityCoverage> {
  const byId = (el: Element, id: string) => (el.getRootNode() as Document | ShadowRoot).getElementById(id);
  const ariaHidden = (el: Element) => {
    for (let node: Element | null = el; node; node = parent(node))
      if (node.getAttribute('aria-hidden')?.toLowerCase() === 'true') return true;
    return false;
  };
  const unmeasured: NonNullable<AccessibilityCoverage['tooltips']>['unmeasured'] = [];
  const rules: Record<string, RuleId> = {
    'button-name': 'accessible-name', 'input-button-name': 'accessible-name',
    'input-image-alt': 'accessible-name', 'aria-tab-name': 'accessible-name',
    'aria-meter-name': 'accessible-name', 'aria-progressbar-name': 'accessible-name',
    'aria-tooltip-name': 'accessible-name', 'aria-treeitem-name': 'accessible-name',
    'link-name': 'accessible-name', 'aria-command-name': 'accessible-name',
    'aria-dialog-name': 'accessible-name', 'aria-input-field-name': 'form-label',
    'aria-toggle-field-name': 'form-label', 'select-name': 'form-label',
    'label': 'form-label', 'label-title-only': 'form-label',
    'label-content-name-mismatch': 'label-consistency',
    'aria-valid-attr-value': 'control-state', 'aria-required-attr': 'control-state',
    'aria-allowed-attr': 'control-state', 'aria-prohibited-attr': 'control-state',
    'aria-valid-attr': 'control-state', 'aria-roles': 'control-state',
    'aria-conditional-attr': 'control-state', 'aria-required-children': 'control-state',
    'aria-required-parent': 'control-state',
    'aria-hidden-focus': 'keyboard-operation', 'target-size': 'target-size',
  };
  const nameGuide = ['an accessible name', 'Add visible text or an aria-label that says what the element does.', 'no accessible name'];
  const labelGuide = ['a programmatic form label', 'Use a label element, aria-label, or aria-labelledby. Keep placeholders as examples.', 'no programmatic form label'];
  // The expected result, the fix, and for some rules the failure. Other text comes from the engine.
  const guidance: Record<string, string[]> = {
    'label-content-name-mismatch': ['an accessible name that contains the visible text', 'Start the accessible name with the visible text, or remove the aria-label that replaces it.'],
    'aria-valid-attr-value': ['valid ARIA attribute values', 'Correct the value or remove the attribute.'],
    'aria-required-attr': ['all ARIA attributes that the role requires', 'Add the missing attributes, or use a native element.'],
    'aria-allowed-attr': ['only ARIA attributes that the role supports', 'Remove the attribute, or use a role that supports it.'],
    'aria-conditional-attr': ['ARIA attributes that agree with the native state', 'Remove the attribute, or match it to the native state.'],
    'aria-prohibited-attr': ['a role that supports the ARIA attribute', 'Give the element a suitable role, or remove the attribute.'],
    'aria-valid-attr': ['ARIA attributes that exist', 'Correct the attribute name.'],
    'aria-roles': ['a valid ARIA role', 'Use a valid role, or remove the role attribute.'],
    'aria-required-children': ['only child roles that the parent role allows', 'Give the children a permitted role, or remove the role from the parent.'],
    'aria-required-parent': ['a parent with the role that this role requires', 'Put the element in a parent with the required role, or remove its role.'],
    'aria-hidden-focus': ['no focusable elements inside aria-hidden content', 'Remove aria-hidden, or make the content inert.', 'a focusable element inside aria-hidden content'],
    'target-size': ['a target of at least 24px by 24px, or enough space around it', 'Make the target larger, or move it away from other targets.'],
  };
  const result = await engine.run(document, {
    runOnly: Object.keys(rules), iframes: false, elementRef: true,
    rules: Object.fromEntries(Object.keys(rules).map(id => [id, { enabled: true }])),
    resultTypes: ['violations', 'incomplete'],
  });
  // The page can remove elements while the engine runs. The engine has no data for them.
  const elements = checkedElements.filter(el => el.isConnected), controls = checkedControls.filter(el => el.isConnected);
  const reflectedProperties = {
    'aria-labelledby': 'ariaLabelledByElements', 'aria-describedby': 'ariaDescribedByElements',
    'aria-controls': 'ariaControlsElements', 'aria-owns': 'ariaOwnsElements',
    'aria-activedescendant': 'ariaActiveDescendantElement', 'aria-details': 'ariaDetailsElements',
    'aria-errormessage': 'ariaErrorMessageElements', 'aria-flowto': 'ariaFlowToElements',
  };
  const brokenReferences = new Map<Element, string[]>();
  for (const el of elements) {
    for (const [attr, property] of Object.entries(reflectedProperties)) {
      if (!el.hasAttribute(attr)) continue;
      // Element reflection sets the attribute to "" and keeps the references in the property.
      const value = (el as unknown as Record<string, Element | readonly Element[] | null | undefined>)[property];
      if ((value instanceof Element || value?.length) && !el.getAttribute(attr)?.trim()) continue;
      if (attr === 'aria-errormessage' && (el.getAttribute('aria-invalid') ?? 'false').toLowerCase() === 'false') continue;
      // A collapsed popup can create its controlled element only when opened.
      if ((attr === 'aria-controls' || attr === 'aria-owns') && el.getAttribute('aria-expanded') === 'false') continue;
      const ids = el.getAttribute(attr)!.trim().split(/\s+/).filter(Boolean);
      const missing = ids.filter(id => !byId(el, id));
      if (ids.length && !missing.length) continue;
      brokenReferences.set(el, [...brokenReferences.get(el) ?? [], attr]);
      add('aria-reference', el, `${attr}: ${missing.join(', ') || 'empty reference'}`, 'ARIA references to existing element IDs', 'Correct the IDs or render the referenced elements.', null, { status: 'failed', category: 'accessibility' });
    }
  }
  const ownText = (el: Element) => [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent ?? '').join(' ').trim();
  // WCAG 2.5.8: a circle of 24px on a small target must not touch another target, or the circle of another small target.
  const spaced = (el: Element, neighbors: Element[]) => {
    const size = 24, { left, right, top, bottom } = el.getBoundingClientRect(), x = (left + right) / 2, y = (top + bottom) / 2;
    // The browser finds no element at a point outside the window. The boxes of the link give the answer there.
    const inWindow = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, hit = inWindow ? (el.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y) : null;
    // A panel can scroll the center of the target out of its box, or below a sticky heading. The same applies there.
    const scrolledAway = (() => {
      for (let node = hit; node && !node.contains(el); node = parent(node)) if (/sticky|fixed/.test(getComputedStyle(node).position)) return true;
      for (let node = parent(el); node && node !== document.body && node !== document.documentElement; node = parent(node)) {
        const { overflowX, overflowY } = getComputedStyle(node), box = node.getBoundingClientRect();
        if (/auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight && (y < box.top || y > box.bottom) || /auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth && (x < box.left || x > box.right)) return true;
      }
      return false;
    })();
    const seen = inWindow && !scrolledAway;
    const onTarget = seen ? !!hit && el.contains(hit) : [el, ...el.querySelectorAll('*')].some(node => [...node.getClientRects()].some(box => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom));
    return onTarget && neighbors.length > 0 && neighbors.every(other => {
      const box = other.getBoundingClientRect();
      if (Math.hypot(x - Math.min(Math.max(x, box.left), box.right), y - Math.min(Math.max(y, box.top), box.bottom)) < size / 2) return false;
      return box.width >= size && box.height >= size || Math.hypot(x - (box.left + box.right) / 2, y - (box.top + box.bottom) / 2) >= size;
    });
  };
  // An image, or a box such as code, can be taller than the line of its link. The engine does not measure this target. A click on this box also uses the link.
  // The engine also gives no size when the content of a target is a little larger than the target. This content is a part of the target.
  const wrappedTarget = (el: Element, overflow: boolean) => {
    if (!overflow && (!el.matches('a[href]') || ownText(el) || el.children.length !== 1)) return null;
    const area = (target: Element) => {
      const boxes = [target, ...overflow && target === el ? descendants(el).filter(visible) : target.querySelectorAll(':scope > img, :scope > :only-child')].map(node => node.getBoundingClientRect());
      return { left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)), top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom)) };
    };
    const size = 24, own = area(el), x = (own.left + own.right) / 2, y = (own.top + own.bottom) / 2;
    const small = (box: ReturnType<typeof area>) => box.right - box.left < size || box.bottom - box.top < size;
    const crowded = small(own) && elements.some(other => {
      if (other === el || !other.matches('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"]') || other.contains(el) || !visible(other)) return false;
      const box = area(other);
      return Math.hypot(x - Math.min(Math.max(x, box.left), box.right), y - Math.min(Math.max(y, box.top), box.bottom)) < size / 2 ||
        small(box) && Math.hypot(x - (box.left + box.right) / 2, y - (box.top + box.bottom) / 2) < size;
    });
    return { crowded, width: own.right - own.left, height: own.bottom - own.top };
  };
  const listItem = (el: Element) => el.matches('button[tabindex="-1"], a[href][tabindex="-1"]') && /\p{L}{3}/u.test(el.textContent ?? '');
  // The plus and minus buttons of a number field are small. A user can also type the number, so WCAG 2.5.8 makes an exception for them.
  const stepButton = (el: Element) => {
    if (!el.matches('button[tabindex="-1"]') || /\p{L}/u.test(el.textContent ?? '')) return false;
    for (let node = parent(el), level = 0; node && level < 5; node = parent(node), level++) {
      const fields = [...node.querySelectorAll('input')].filter(visible);
      if (!fields.length) continue;
      const [field] = fields, box = field.getBoundingClientRect();
      return fields.length === 1 && node.querySelectorAll('button').length <= 3 && !field.disabled && !field.readOnly && (field.type === 'number' || field.type === 'text' && /^[-+]?\d+(?:[.,]\d+)?$/.test(field.value.trim())) && box.width >= 24 && box.height >= 24;
    }
    return false;
  };
  // CSS can add the visible words or symbols of a link or a button. A screen reader also reads them. An icon font uses private characters without a meaning.
  const plainContent = (words: string) => words.slice(1, -1).replace(/\\([\da-f]{1,6})\s?/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)));
  const generatedWords = (el: Element) => [el, ...descendants(el)].some(node => visible(node) && !ariaHidden(node) && ['::before', '::after'].some(pseudo => {
    const { content, display, visibility } = getComputedStyle(node, pseudo);
    return display !== 'none' && visibility === 'visible' && (content.match(/"(?:[^"\\]|\\.)*"/g) ?? []).some(words => /[^\p{C}\p{Z}]/u.test(plainContent(words)));
  }));
  const scope = new Set(elements);
  const reported = new Set<string>();
  const wrongChildren: { el: Element; children: Set<Element> }[] = [];
  engine.setup(document);
  try {
    for (const [status, results] of [['failed', result.violations], ['unresolved', result.incomplete]] as const) {
      for (const rule of results) for (const node of rule.nodes) {
        const el = node.element;
        // A list that uses the arrow keys keeps its items out of the tab order. A user can still select them with a pointer.
        const listed = rule.id === 'target-size' && status === 'unresolved' && listItem(el) && rule.nodes.filter(other => listItem(other.element) && other.element.classList[0] === el.classList[0]).length > 2;
        const close = [...node.any, ...node.all, ...node.none].flatMap(check => check.relatedNodes ?? []).flatMap(related => related.element ?? []);
        if (!scope.has(el) || !visible(el)) continue;
        // An aria-reference finding already names a missing ID. Keep the engine result only when it is about another attribute.
        if (rule.id === 'aria-valid-attr-value') {
          const attributes = [...node.any, ...node.all, ...node.none].flatMap(check => Array.isArray(check.data) ? check.data as string[] : [check.data?.needsReview ?? '']).map(value => value.split('=')[0]);
          if (attributes.length && attributes.every(attribute => brokenReferences.get(el)?.includes(attribute))) continue;
        }
        // The browser ignores an empty value on a number field and uses the value of the field.
        if (rule.id === 'aria-valid-attr-value' && status === 'unresolved' && el.matches('input[type="number"], input[type="range"]') && [...node.any, ...node.all, ...node.none].every(check => check.data?.messageKey === 'empty' && /^aria-value/.test(check.data.needsReview ?? ''))) continue;
        // The standard defines this role. The engine does not know it.
        if (rule.id === 'aria-roles' && el.getAttribute('role')?.trim().toLowerCase() === 'generic') continue;
        // An empty sort order means that the column is not sorted, the same as no value.
        if (rule.id === 'aria-valid-attr-value' && status === 'unresolved' && [...node.any, ...node.all, ...node.none].every(check => check.data?.messageKey === 'empty' && /^aria-sort/.test(check.data.needsReview ?? ''))) continue;
        // The engine reports a name on an element without a role for review when the element has text. A screen reader reads this text.
        if (rule.id === 'aria-prohibited-attr' && status === 'unresolved') continue;
        // A name gives a part of an SVG picture a role. The engine does not know these roles.
        if (rule.id === 'aria-prohibited-attr' && el instanceof SVGGraphicsElement && !el.getAttribute('role')?.trim()) continue;
        // The engine cannot tell if a dialog keeps the focus away from the hidden page. Focus guards do this.
        if (rule.id === 'aria-hidden-focus' && status === 'unresolved' && openModals().some(modal => !el.contains(modal) && guardsFocus(modal))) continue;
        const id = rules[rule.id];
        let visibleLabel = '';
        if (id === 'form-label' && ariaHidden(el)) continue;
        if (['link-name', 'button-name', 'aria-command-name'].includes(rule.id) && generatedWords(el)) continue;
        if (rule.id === 'label-content-name-mismatch') {
          // A keyboard shortcut beside the label is a hint. It is not part of the label.
          const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
          // Text for screen readers, such as text at an opacity of 0.01, is not part of the visible label.
          const unseen = descendants(el).some(node => !visible(node) && getComputedStyle(node).display !== 'none' && ownText(node));
          // The items inside an open item of a tree or a menu have their own labels.
          const inner = el.matches('[role="treeitem"], [role="menuitem"]') ? [...el.querySelectorAll('[role="group"], [role="menu"], [role="treeitem"], [role="menuitem"]')] : [];
          const shown = (unseen || inner.length ? [el, ...descendants(el)].filter(node => visible(node) && !inner.some(item => item.contains(node))).map(ownText).join(' ') : engine.commons.text.visible(el)).trim(), keys = [...el.querySelectorAll('kbd')].map(key => key.textContent?.trim()).join('');
          const label = plain(keys && plain(shown).endsWith(plain(keys)) ? plain(shown).slice(0, -plain(keys).length || undefined) : shown.replace(/(?:(?:[⌘⌃⌥⇧]|ctrl|cmd)[\s+-]*)+(?:[\p{L}\p{N}/.,]|enter|esc)?$/iu, ''));
          if ((label || unseen || inner.length) && plain(engine.commons.text.accessibleText(el)).includes(label)) continue;
          // A symbol such as an arrow has no words to compare.
          if (status === 'unresolved' && !/[\p{L}\p{N}]/u.test(shown)) continue;
          visibleLabel = shown;
        }
        // The engine cuts a target into pieces when an icon covers a part of it. It then measures from the center of a thin piece.
        // The content of a target is not a neighbor.
        const content = close.length > 0 && close.every(other => el.contains(other));
        if (rule.id === 'target-size' && !content && spaced(el, close)) continue;
        if (rule.id === 'target-size' && status === 'unresolved' && stepButton(el)) continue;
        const wrapped = rule.id === 'target-size' && status === 'unresolved' ? wrappedTarget(el, content) : null;
        if (wrapped && !wrapped.crowded) continue;
        // A child with a wrong role is an error for each parent role around it. Report it once, on the outer parent.
        if (rule.id === 'aria-required-children' && status === 'failed') {
          const children = new Set([...node.any, ...node.all, ...node.none].flatMap(check => check.relatedNodes ?? []).flatMap(related => related.element ?? []));
          if (children.size && wrongChildren.some(outer => outer.el.contains(el) && [...children].every(child => outer.children.has(child)))) continue;
          wrongChildren.push({ el, children });
        }
        const key = `${id}:${elements.indexOf(el)}`;
        if (reported.has(key)) continue;
        reported.add(key);
        const messages = [...new Set([...node.none, ...node.all, ...node.any].map(check => check.message?.trim().replace(/\.$/, '')).filter(Boolean))].join('; ');
        const [expected, fix, failure] = guidance[rule.id] ?? (id === 'accessible-name' ? nameGuide : id === 'form-label' ? labelGuide : [rule.help, 'Fix the reported control.']);
        let actual = status === 'failed' && failure || messages || rule.description;
        if (wrapped) actual = `Target has insufficient size (${Number(wrapped.width.toFixed(1))}px by ${Number(wrapped.height.toFixed(1))}px, should be at least 24px by 24px) and is too close to another target`;
        if (status === 'failed' && rule.id === 'label-content-name-mismatch') {
          const quote = (text: string) => `"${text.trim().length > 80 ? `${text.trim().slice(0, 79)}…` : text.trim()}"`;
          actual = `${quote(visibleLabel)} with the name ${quote(engine.commons.text.accessibleText(el))}`;
        }
        add(id, el, actual, expected, `${fix} See ${rule.helpUrl}`, null,
          { status: wrapped || listed && close.length ? 'failed' : status, category: 'accessibility', sourceRule: rule.id, helpUrl: rule.helpUrl });
      }
    }
    const refs = (el: Element) => (el as Element & { ariaLabelledByElements?: readonly Element[] | null }).ariaLabelledByElements ?? (el.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean).map(id => byId(el, id));
    const labelText = (el: Element) => engine.commons.text.accessibleText(el, { inLabelledByContext: true }).trim();
    const hasLabelText = (label: Element, control: Element): boolean => {
      if (label === control) return false;
      if (!label.contains(control)) return Boolean(labelText(label));
      // A field's placeholder is not text in its wrapping label.
      return [...label.childNodes].some(node => node.nodeType === Node.TEXT_NODE ? Boolean(node.textContent?.trim()) : node instanceof Element && hasLabelText(node, control));
    };
    for (const el of elements) {
      if (!ariaHidden(el) && el.matches('input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]), textarea, select')) {
        const named = el.getAttribute('aria-label')?.trim() || refs(el).some(ref => ref && labelText(ref)) || [...((el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).labels || [])].some(label => hasLabelText(label, el));
        if (!named && !reported.has(`form-label:${elements.indexOf(el)}`)) add('form-label', el, 'no label beyond a placeholder or title', 'a programmatic form label', 'Use a label element, aria-label, or aria-labelledby. Keep placeholders as examples.', null, { status: 'failed', category: 'accessibility' });
      }
      // A referenced popup must resolve to one menu in the control's own root.
      if (!ariaHidden(el) && ['true', 'menu'].includes(el.getAttribute('aria-haspopup') ?? '') &&
          el.hasAttribute('aria-controls') && !reported.has(`control-state:${elements.indexOf(el)}`)) {
        const ids = (el.getAttribute('aria-controls') || '').trim().split(/\s+/).filter(Boolean);
        const validMenu = ids.length > 0 && ids.every(id => {
          const targets = (el.getRootNode() as Document | ShadowRoot).querySelectorAll(`#${CSS.escape(id)}`);
          return targets.length === 1 && targets[0].getAttribute('role') === 'menu';
        });
        if (!validMenu && !brokenReferences.get(el)?.includes('aria-controls')) add('control-state', el, `aria-controls="${el.getAttribute('aria-controls')}" needs popup review`, 'a unique controlled menu',
          'Open the menu and check its role and reference.', null, { status: 'unresolved', category: 'accessibility' });
      }
      if (el.matches('[data-ui-disclosure], button[aria-haspopup="menu"], button[aria-haspopup="true"], [role="button"][aria-haspopup="menu"], [role="button"][aria-haspopup="true"]')) {
        if (!['true', 'false'].includes(el.getAttribute('aria-expanded') ?? '')) add('control-state', el, 'missing or invalid aria-expanded', 'aria-expanded="true" or "false"', 'Expose the current expanded state and update it when the panel changes.', null, { status: 'failed', category: 'accessibility' });
        if (el.hasAttribute('data-ui-disclosure')) {
          const id = el.getAttribute('aria-controls');
          const panel = byId(el, id ?? '');
          if (!id?.trim() || (!panel && el.getAttribute('aria-expanded') !== 'false')) add('control-state', el, 'no controlled panel', 'aria-controls naming the disclosure panel', 'Connect the disclosure button to its panel.', null, { status: 'failed', category: 'accessibility' });
          if (panel && ['true', 'false'].includes(el.getAttribute('aria-expanded') ?? '') && (el.getAttribute('aria-expanded') === 'true') !== hasVisibleContent(panel)) add('control-state', el, 'aria-expanded does not match panel visibility', 'expanded state matching the controlled panel', 'Update aria-expanded and panel visibility together.', panel, { status: 'failed', category: 'accessibility' });
        }
      }
    }
    // A visible label has a letter or digit. Icon-font glyphs in the Private Use Area and symbols are not labels.
    const label = (text: string) => /[\p{L}\p{N}]/u.test(text);
    // Generated ::before and ::after text is a visible label too.
    const generatedLabel = (el: Element) => [el, ...descendants(el)].some(node => visible(node) && generatedTextStyles(node).some(({ text }) => label(text)));
    for (const el of controls.filter(el => !el.matches(':disabled') && !el.closest('[aria-disabled="true"]'))) {
      if (!engine.commons.dom.isVisibleOnScreen(el) || label(engine.commons.text.visible(el)) || el.matches('input') || generatedLabel(el)) continue;
      // A clickable card, a video cover, or a drop zone is not an icon button. A tooltip would cover its content.
      const { width, height } = el.getBoundingClientRect();
      if (width >= 96 && height >= 96) continue;
      const ids = `${el.getAttribute('aria-describedby') || ''} ${el.getAttribute('data-ui-tooltip') || ''}`.trim().split(/\s+/).filter(Boolean);
      const tooltip = ids.map(id => byId(el, id)).find(node => node?.getAttribute('role') === 'tooltip' && node.textContent?.trim());
      const pending = (el.getAttribute('data-ui-tooltip') ?? '').split(/\s+/).filter(Boolean).some(id => !byId(el, id));
      if (!tooltip && pending) unmeasured.push({ selector: el.id ? `#${CSS.escape(el.id)}` : el.tagName.toLowerCase(), reason: 'The declared tooltip is not mounted. Open it to check its content and bounds.' });
      else if (!tooltip) add('icon-button-tooltip', el, 'no linked text tooltip', 'a text tooltip for a button without a visible text label', 'Give the button an accessible name. Connect a role="tooltip" element with aria-describedby or data-ui-tooltip, and show it on hover and keyboard focus.', null, { status: 'failed', category: 'design' });
    }
    const nativeModal = document.elementFromPoint(0, 0)?.closest('dialog:modal');
    const inert = (el: Element) => {
      for (let node: Element | null = el; node; node = parent(node)) if (node.hasAttribute('inert')) return true;
      return false;
    };
    // A modal inside an aria-hidden or inert subtree is a lower layer, not the active modal.
    const modals = elements.filter(el => el.matches('dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]') && !ariaHidden(el) && !inert(el));
    // Hit-test the overlap of two modals. The modal that paints there first is on top.
    const covers = (top: Element, below: Element) => {
      if (below.contains(top)) return true;
      if (top.contains(below)) return false;
      const a = top.getBoundingClientRect(), b = below.getBoundingClientRect();
      const left = Math.max(a.left, b.left, 0), right = Math.min(a.right, b.right, innerWidth);
      const topEdge = Math.max(a.top, b.top, 0), bottom = Math.min(a.bottom, b.bottom, innerHeight);
      if (right <= left || bottom <= topEdge) return false;
      const hit = document.elementsFromPoint((left + right) / 2, (topEdge + bottom) / 2).find(node => top.contains(node) || below.contains(node));
      return Boolean(hit && top.contains(hit));
    };
    for (const dialog of modals) {
      if (nativeModal && dialog !== nativeModal && !nativeModal.contains(dialog)) continue;
      // Only the top modal of a stack must contain focus.
      if (modals.some(other => other !== dialog && covers(other, dialog))) continue;
      if (!dialog.contains((dialog.getRootNode() as Document | ShadowRoot).activeElement)) add('dialog-focus', dialog, 'focus outside the open modal', 'focus inside the open modal', 'Move focus into the modal when it opens. Test focus containment and return with an interaction plan.', null, { status: 'failed', category: 'accessibility' });
    }
  } finally { engine.teardown(); }
  return { pageRules: [...new Set<RuleId>([...Object.values(rules), 'aria-reference', 'icon-button-tooltip', 'dialog-focus'])], interactionRules: 'not tested without an interaction plan', ...(unmeasured.length ? { tooltips: { checked: [], unmeasured } } : {}) };
}
