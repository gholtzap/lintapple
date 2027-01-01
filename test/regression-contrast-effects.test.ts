import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const icon = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect width="16" height="16" fill="#111"/></svg>';
test('Text contrast does not pass text that filters or blend modes repaint', () => auditCases('contrast-effects', 'text-contrast', [
  { name: 'ancestor opacity filter', html: html('', '<div style="filter:opacity(0.2)"><p>Filtered pale text</p></div>'), expected: ['unresolved'] },
  { name: 'own brightness filter', html: html('', '<p style="filter:brightness(4)">Filtered text</p>'), expected: [] },
  { name: 'filter that changes black and white', html: html('', '<div style="filter:brightness(.5)"><p>Filtered text</p></div>'), expected: ['unresolved'] },
  { name: 'text blend mode', html: html('', '<div style="background:#808080"><p style="color:#000;mix-blend-mode:difference">Blended text</p></div>'), expected: ['unresolved'] },
  { name: 'ancestor blend mode', html: html('', '<div style="mix-blend-mode:multiply;background:#fff"><p>Blended text</p></div>'), expected: ['unresolved'] },
  { name: 'backdrop filter behind transparent text box', html: html('', '<div style="background:#fff"><div style="backdrop-filter:invert(1)"><p>Overlay text</p></div></div>'), expected: ['failed'] },
  { name: 'backdrop filter under opaque panel', html: html('', '<div style="backdrop-filter:blur(8px);background:#fff"><p>Panel text</p></div>'), expected: [] },
  { name: 'drop shadow under opaque card', html: html('', '<div style="filter:drop-shadow(0 2px 4px #0004);background:#fff;padding:8px"><p>Card text</p></div>'), expected: [] },
  { name: 'filter on unrelated sibling', html: html('', `<div><span style="filter:drop-shadow(0 1px 2px #000);display:inline-block">${icon}</span><p>Readable text</p><div style="filter:blur(4px);height:20px;background:#eee"></div></div>`), expected: [] },
  { name: 'identity filters', html: html('', '<div style="filter:blur(0) brightness(1) opacity(100%)"><p>Readable text</p></div>'), expected: [] },
  { name: 'plain readable text', html: html('', '<p>Readable text</p>'), expected: [] },
  { name: 'plain pale text', html: html('', '<p style="color:#aaa">Pale text</p>'), expected: ['failed'] },
  { name: 'ancestor opacity', html: html('', '<div style="opacity:0.2"><p>Faint text</p></div>'), expected: ['failed'] },
]));

// Leaflet gives each tile of a map this blend mode. The accessibility engine does not know it.
const tiles = (link: string, note: string) => html(`.map{position:relative;height:120px;background:#ddd}.tile{position:absolute;inset:0;background:#dfe8d8;mix-blend-mode:plus-lighter}.map a{position:absolute;left:12px;top:60px;color:${link}}.note{color:${note}}`,
  '<div class="map"><div class="tile"></div><a href="#map">Map data</a></div><p class="note">Opening hours</p>');
test('text-contrast checks all text when one text is on a map with blended tiles', () => auditCases('blended-tiles', 'text-contrast', [
  { name: 'readable text', html: tiles('#111', '#111'), expected: [] },
  { name: 'pale text below the map', html: tiles('#111', '#bbb'), expected: ['failed'] },
  { name: 'pale text on the map', html: tiles('#aaa', '#111'), expected: ['failed'] },
]));
