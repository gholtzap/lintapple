import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// Draw a real 200x100 picture in the browser, then show it with the given CSS.
const photo = (css: string, attributes = 'alt="Team at work"', type = 'image/png') => html(`img{${css}}`, `<img ${attributes}><script data-static>{
const canvas = Object.assign(document.createElement('canvas'), { width: 200, height: 100 });
canvas.getContext('2d').fillRect(20, 20, 50, 50);
document.querySelector('img').src = canvas.toDataURL('${type}');
}</script>`);
const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>')}`;
test('image-distortion reports photos with changed proportions', () => auditCases('image-distortion', 'image-distortion', [
  { name: 'squashed photo', html: photo('width:200px;height:40px'), expected: ['failed'] },
  { name: 'stretched JPEG', html: photo('width:100px;height:100px', 'alt="Team at work"', 'image/jpeg'), expected: ['failed'] },
  { name: 'photo without alternate text', html: photo('width:100px;height:100px', ''), expected: ['failed'] },
  { name: 'natural proportions', html: photo('width:100px;height:auto'), expected: [] },
  { name: 'padding around the photo', html: photo('width:100px;height:50px;padding:20px;box-sizing:content-box'), expected: [] },
  { name: 'small rounding difference', html: photo('width:100px;height:48px'), expected: [] },
  { name: 'cropped photo', html: photo('width:100px;height:100px;object-fit:cover'), expected: [] },
  { name: 'contained photo', html: photo('width:100px;height:100px;object-fit:contain'), expected: [] },
  { name: 'decorative gradient', html: photo('width:100px;height:100px', 'alt=""'), expected: [] },
  { name: 'positioned background', html: photo('position:absolute;width:100px;height:100px'), expected: [] },
  { name: 'positioned background wrapper', html: photo('width:100px;height:100px').replace(/<img ([^>]*)>/, '<div style="position:absolute;inset:0"><picture><source><img $1></picture></div><p>Text</p>'), expected: [] },
  { name: 'photo in a positioned card with text', html: photo('width:100px;height:100px').replace(/<img ([^>]*)>/, '<div style="position:absolute"><img $1><p>Text</p></div>'), expected: ['failed'] },
  { name: 'SVG keeps its proportions', html: html('img{width:100px;height:100px}', `<img src="${svg}" alt="Chart">`), expected: [] },
  { name: 'hidden photo', html: photo('width:100px;height:100px;visibility:hidden').replace('<img', '<p>Text</p><img'), expected: [] },
]));
