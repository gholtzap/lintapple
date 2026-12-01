// Small fixture for the incremental CI example.
export const policy = {
  viewports: [{ width: 390, height: 844 }],
  colorSchemes: ['light'],
  layoutSeparationRules: [{
    selector: '#preview',
    before: '#artwork',
    after: '#caption',
    axis: 'vertical',
    minGap: 8,
  }],
};

export const interactions = {
  states: [{
    name: 'Preview open',
    action: 'click',
    selector: '#open-preview',
    ready: { selector: '#preview' },
    scope: ['#preview'],
  }],
};

export function fixture({ insertSibling = false, overlap = false, oldSize = 17 } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Album</title>
  <style>
    html { background: white; color: #202020; font: 16px/24px system-ui; }
    main, dialog { max-width: calc(100vw - 48px); }
    p { margin: 0; }
    #album { display: grid; gap: 12px; justify-items: start; }
    button { font: inherit; padding: 8px 12px; color: inherit; background: white; }
    dialog { padding: 16px; color: inherit; background: white; }
    #preview-content { display: grid; gap: 12px; }
    #artwork { width: 144px; height: 96px; background: #dfe6f4; }
    #caption { transform: translateY(${overlap ? '-16px' : '0'}); }
    #old-size { font-size: ${oldSize}px; }
  </style>
</head>
<body>
  <main id="album" data-ui-stack>
    ${insertSibling ? '<p>One image</p>' : ''}
    <p id="old-size" data-testid="album-name">Photo album</p>
    <button id="open-preview" type="button" data-ui-container>Open preview</button>
  </main>
  <dialog id="preview" aria-label="Image preview">
    <div id="preview-content" data-ui-stack>
      <div id="artwork" role="img" aria-label="Blue rectangle"></div>
      <p id="caption">Image caption</p>
      <form method="dialog"><button data-ui-container>Close</button></form>
    </div>
  </dialog>
  <script>
    document.querySelector('#open-preview').onclick = () => document.querySelector('#preview').showModal();
  </script>
</body>
</html>`;
}
