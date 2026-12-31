import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const broken = 'data:image/png;base64,AAAA';
const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
const emptySvg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"/>')}`;
test('image-loading reports visible images that fail to load', () => auditCases('image-loading', 'image-loading', [
  { name: 'broken image', html: html('', `<img src="${broken}" alt="Sales chart">`), expected: ['failed'] },
  { name: 'broken decorative image with a size', html: html('', `<img src="${broken}" alt="" width="50" height="50">`), expected: ['failed'] },
  { name: 'broken picture source', html: html('', `<picture><source srcset="${broken}"><img src="${pixel}" alt="Photo"></picture>`), expected: ['failed'] },
  { name: 'broken image in a shadow root', html: html('', `<div id="host"></div><script>document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML = '<img src="${broken}" alt="Sales chart">';</script>`), expected: ['failed'] },
  { name: 'loaded image', html: html('', `<img src="${pixel}" alt="Photo" width="50" height="50">`), expected: [] },
  { name: 'loaded SVG without a natural size', html: html('', `<img src="${emptySvg}" alt="Shape" width="50" height="50">`), expected: [] },
  { name: 'hidden broken image', html: html('', `<p>Text</p><img src="${broken}" alt="Sales chart" style="display:none">`), expected: [] },
  { name: 'fallback replaces a broken image', html: html('', `<img src="${broken}" alt="Photo" onerror="this.onerror=null;this.src='${pixel}'">`), expected: [] },
  { name: 'broken decorative logo with a CSS height', html: html('a{display:flex;gap:8px}img{height:24px}', `<a href="/"><img src="${broken}" alt="">Home page</a>`), expected: ['failed'] },
  { name: 'broken decorative image alone in a link', html: html('a{display:flex;width:0}img{height:24px}', `<p>Text</p><a href="/" aria-label="Home"><img src="${broken}" alt=""></a>`), expected: ['failed'] },
  // The browser removes the CSS size of a failed inline image. No value then shows that the page has a place for it.
  { name: 'broken decorative inline image without size attributes', html: html('img{height:24px}', `<p>Text <img src="${broken}" alt=""></p>`), expected: [] },
  { name: 'broken tracking image', html: html('a{display:flex}', `<a href="/"><img src="${broken}" alt="" width="1" height="1">Home page</a><img src="${broken}" alt="">`), expected: [] },
  { name: 'broken decorative image in a closed menu', html: html('div{height:0;overflow:hidden}img{height:24px}', `<p>Text</p><div><img src="${broken}" alt=""></div>`), expected: [] },
  { name: 'image without a source', html: html('', '<img alt="Photo" width="50" height="50">'), expected: [] },
  { name: 'lazy image that has not started', html: html('', '<p>Text</p><div style="height:9000px"></div><img loading="lazy" src="http://127.0.0.1:9/missing.png" alt="Photo" width="50" height="50">'), expected: [] },
]));
