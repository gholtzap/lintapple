<img src="https://lintapple.vercel.app/assets/logo.png" width="96" height="96" alt="lintapple logo">

# lintapple

It should be impossible for AI to make a bad UI.

**A UI linter for web pages.** Run it from your terminal or Playwright tests to check rendered pages against fixed design rules. The optional source command checks design system use in your code through ESLint and `@shadcn/lint`.

[npm](https://www.npmjs.com/package/lintapple) · [Demo](https://lintapple.vercel.app/)

Page checks include open shadow roots. Finding selectors use Playwright's `>> :scope >` path to name elements inside them. Native CSS selectors in policies still follow each root's CSS scope. Action groups, component stacks, button containers, content containers, and clipping areas use the rendered tree: slotted elements and shadow content belong to the groups and containers around their hosts. Closed shadow roots are not accessible to the checker.

## Install

Requires Node.js 22 or later. Run in your app’s project directory:

```sh
npm install -D lintapple && npx lintapple init
```

This creates `ui-policy.json` and a `lint:ui` script. Existing settings are kept.
Set the fonts and text sizes in `ui-policy.json` to match your app. Set the app URL in the `lint:ui` script; the default is `http://localhost:3000`.

## Use

Start your app, then run:

```sh
npm run lint:ui
```

Text reports group repeated problems and list their states, screen sizes, and themes.
The JSON report keeps every finding and adds a `summary` with counts by rule and groups with all measurements.
A group is one problem that one change can fix. It has the same rule, expected value, interaction phase, document, and frame path. It includes all elements that have the same tags and classes, such as the cells of a table column. Text contrast is grouped by the text color on similar backgrounds, and font findings by the measured font or size. Missing labels, text, and images are separate problems, except in repeated table rows and list items. Findings with an `elementKey` are grouped by that key. Each group has an `elements` count, and each occurrence has its selector. Measured values can differ between occurrences.
When an element leaves the screen, `viewport-bounds` reports that element. It reports an element inside it only when that element goes further. The empty height of a transparent box above or below the screen is not an error. The empty part of a transparent fixed box at the side of the screen is also not an error. The end of a ribbon, which is a strip that goes past its parent by the same small distance on both sides, is not an error when its content stays inside the parent or the page. The corners of a band that turns across a top corner of the page are also not an error, when its text and images are in view. Extra space at the end of a corner button is also not an error, when all of its text and icons are on the screen. `horizontal-overflow` reports page overflow that no `viewport-bounds` finding explains. When `html` and `body` both hide their overflow, it reports only visible text and controls that the body cuts.
Confirmed failures and unresolved checks have separate counts. Unresolved checks require review and still exit with code `1`.
The CLI writes the active font policy to stderr before the check. A font mismatch means the page differs from that policy.
Text sizes are layout sizes: the computed font size multiplied by CSS `zoom` and, for SVG text and `foreignObject` content, by the SVG viewport scale. `fontSizes` and `typeRules` use this size. CSS transforms such as `scale()` do not change it, because they often change during animations. A stretched or skewed SVG scale gives an unresolved `font-size` finding.
Each finding includes the rule, element, measured value, and suggested fix.
Exit codes: `0` passed, `1` findings, `2` check did not finish.

The `font-family` check reads the font stack of each text element. The first family must be approved. The check then finds the first family in the stack that can render: a generic family such as `sans-serif` or `system-ui`, `-apple-system`, `BlinkMacSystemFont`, a loaded `@font-face` font, or an installed font. That family must also be approved. For example, with `"fonts": ["Inter"]`, `font-family: Inter, Arial` fails when Inter is not loaded or installed, because the text renders in Arial. A stack such as `"SF Pro Text", system-ui` passes on a platform without SF Pro when `system-ui` is approved. A font that is still loading gives an unresolved finding. The check uses the fonts of the checked browser, so install or load the approved fonts on CI machines.

To check another URL or save a JSON report:

```sh
npx lintapple http://localhost:3000 --json
```

The URL check waits up to 3 seconds after the page loads until its requests and entry animations finish and it adds no elements for 150 ms. It also waits while a script changes names in `title` or `aria-label`, moves elements with inline styles, or draws an SVG chart, and for a visible `aria-busy="true"` element, a visible progress bar without `aria-valuenow`, or the NProgress line at the top of a page, to go away. Some pages keep their main content at an opacity of 0 until their data arrives. The check waits for this content when it has text and fills at least half of the window. For a page that needs more time, add `--ready '[data-app-ready]'` with a selector that is visible when the page is ready.

## Check source code

`lintapple <url>` checks the rendered page. `lintapple source` reads source files and runs the project's enabled `shadcn/*` rules through ESLint. It does not start a browser.

To try the examples from this repository:

```sh
npm ci
npm run source:example
npm run source:example:good
```

The first example reports raw colors and arbitrary spacing, and exits with code `1`. The corrected example exits with code `0`. Edit `examples/source/src/bad.tsx` and run the first command again to try a fix.

For your own React and Tailwind v4 project, install the source tools:

```sh
npm install -D eslint @shadcn/lint @typescript-eslint/parser
```

Use ESLint 9.30 or later in major version 9 or 10. Each tool's Node.js requirements also apply. The examples use ESLint 9 to support Node.js 22.0. ESLint 10 requires Node.js 22.13 or later on that release line.

Add the following block to your existing ESLint flat configuration. If you have no configuration, save it as `eslint.config.mjs`. Keep your existing parser setup if it already supports TSX.

```js
import { plugin as shadcn } from '@shadcn/lint';
import tsParser from '@typescript-eslint/parser';

export default [{
  files: ['**/*.{ts,tsx}'],
  languageOptions: {
    parser: tsParser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  plugins: { shadcn },
  rules: {
    'shadcn/no-raw-colors': 'error',
    'shadcn/no-arbitrary-values': 'error',
    'shadcn/require-static-classes': 'error',
  },
}];
```

Then run:

```sh
npx lintapple source src
npx lintapple source 'src/**/*.tsx' --json
```

Paths default to the current directory. Quote globs so ESLint can expand them. `--config path` selects an ESLint configuration for this command. Source rules stay in ESLint configuration; `ui-policy.json` is only for browser checks. Normal `lintapple init` still sets up browser checks.

Only rules registered under `shadcn/*` run. Other ESLint rules still need your normal lint command. The source tools are optional and are not installed by Lintapple. Use [shadcn/lint's configuration guide](https://github.com/shadcn-ui/lint#settings) to connect your theme and components, or enable component rules such as `no-restyle`.

Set `tailwind.css` in your project's `components.json` when the app has more than one CSS entry point. Use its existing component alias. For example:

```json
{
  "tailwind": { "css": "src/app/globals.css" },
  "aliases": { "ui": "@/components/ui" }
}
```

The alias must resolve through the project's TypeScript paths or package exports. For theme packages such as Kumo, add `settings: { shadcn: { themeImports: ['^@cloudflare/kumo/'] } }` to the ESLint block. Relative theme imports are read by the source engine. Lintapple uses the engine's public project API to report the selected theme; it does not implement theme discovery.

Text and JSON reports list checked files, enabled rules, the ESLint config, selected theme, and engine and plugin versions. They also list files without design checks. JSON keeps native ESLint messages and suggestions and includes `diagnostics`, `errors`, and `status`. Upstream setup warnings produce an incomplete result. Missing themes produce an incomplete result for token rules.

Suggestions are unverified and are never applied. Check the result in the browser before accepting a replacement. For example, replacing `text-[14px]` with `text-product-body` can change line height. A `rem` value also depends on the app's root font size. ESLint ignores and inline suppressions apply.

Exit codes: `0` means the enabled rules passed on the listed files; `1` means findings, including warnings; `2` means the check could not finish. Parser errors, missing setup, inline comments that name an unknown rule, and a scan with no files that have design rules are not passes. Files listed as skipped have no design-check coverage. This includes files that ESLint ignores. ESLint's notice for an ignored file is not a finding. Configuration and startup errors go to stderr, including with `--json`.

For Vue, use the existing `vue-eslint-parser` setup and enable the component rule in ESLint:

```sh
npm install -D vue-eslint-parser
```

```js
import vueParser from 'vue-eslint-parser';

// Add this block to the configuration above.
{
  files: ['**/*.vue'],
  languageOptions: { parser: vueParser, parserOptions: { parser: tsParser } },
  plugins: { shadcn },
  settings: { shadcn: { componentImports: ['^@/components/ui/'] } },
  rules: { 'shadcn/no-restyle': ['error', { allow: ['layout'] }] },
}
```

With this rule, `<Button size="sm" class="px-8">Save</Button>` reports a padding override. `<Button size="sm">Save</Button>` passes. The runnable Vue pair is in `examples/source/src/{bad,good}.vue`. Run `lintapple source src/bad.vue` from the example directory. React and Vue use the same command; their ESLint parsers own the syntax. See the [upstream Vue guide](https://github.com/shadcn-ui/lint/blob/main/docs/vue.md) for auto-imports and wrapper support.

This version is verified with React/TSX and Vue templates, Tailwind v4, `@shadcn/lint` 0.2.5, and ESLint 9.39.5 and 10.15.0. Other parsers are not yet verified. Standalone CSS, CSS modules, and Vue style blocks are not checked. It does not check component replacement or component count limits. It does not check layout, contrast, or browser behavior. Run the URL command or your Playwright checks for those checks.

## Use in Playwright

Add this to an existing test after the page is ready:

```ts
import { expectUI } from 'lintapple/playwright';

await expectUI(page, testInfo);
```

Checks apply to the current document. Child frames are not checked automatically.
Each page and state report includes `frameCoverage` with the checked document and omitted child frames, including nested frames. Frame paths such as `main/0/1` identify frames by their child order at the time of the check.
To check a frame, call `checkPage(frame)` separately. This includes cross-origin frames that Playwright can access.
SVG text contrast in a child frame requires a capture area that fits in every containing viewport. Clipped or transformed frames and fractional frame offsets can produce unresolved contrast findings. The check does not scroll the page or its frames.
A check with no findings does not prove that omitted frames pass.

Findings fail the test and attach a JSON report. If a passing page has omitted frames, the helper attaches a coverage report. The helper reads your `ui-policy.json`.
See the [example tests](examples/playwright/).

Page checks wait up to 15 seconds for fonts and layout before they measure the page. Set `readyTimeout` in milliseconds in the fourth argument to `expectUI` or the third argument to `checkPage` to change this limit. If this wait times out, the check reports an execution error.

### Check part of a page

Pass `scope` to report findings for a component. Each CSS selector must match one visible element in the current document. Add a second selector for a popover or menu rendered in a portal.

```ts
await expectUI(page, testInfo, undefined, {
  scope: ['[data-testid="search-trigger"]', '[role="menu"]'],
  identityAttribute: 'data-testid',
});
```

Checks still use the complete document for clipping, spacing, and accessibility context.
A finding is included when its target or related element is within a scope root. Document-level findings are outside a component scope. The attachment includes the selected roots. Coverage totals and the page size limit still apply to the complete document.

Use the same options as the third argument to `checkPage(page, policy, options)`.
In this mode, findings include an `elementKey` when the element has a unique ID or a unique value for the configured data attribute. The data attribute takes priority. Keys in open shadow roots also require a unique key for each host. Use keys to compare findings across states. Findings without a key use the positional selector, which can change when siblings move.

## Mark layout elements

Font, contrast, control size, and screen bounds checks work without extra markup.

The control size check measures the reachable hit area of each button. A button with `display: contents` has no box. The check then measures its one rendered child box or text line. If the button renders more than one box, wrapped text, or generated content, the finding is unresolved and needs visual review. The check also measures `inset()` and `polygon()` clip paths. A polygon passes when a square of the minimum size fits in its center. It fails when its outer box is too small. Other shapes need a review.
Add these attributes for checks that need layout information:

| Attribute | Use on |
| --- | --- |
| `data-ui-stack` | A group whose child spacing must be checked. |
| `data-ui-actions` | A button group whose gaps must be checked. |
| `data-ui-container` | A surface whose button insets must be checked. |
| `data-ui-number` | A changing number that needs equal digit widths. |
| `data-ui-content` | A container whose text must stay inside its edges. |
| `data-ui-align="start"` | A group whose marked elements must align. Use `center` or `end` for other alignments. |
| `data-ui-align-item` | Each element to compare in an alignment group. |
| `data-ui-radius` | An outer surface with equal corner radii and insets. |
| `data-ui-radius-inner` | Its direct inner surface. Its radius must equal the outer radius minus the inset. |

Stack and alignment checks do not use visually hidden elements. These are elements with an empty clip, such as `clip: rect(0, 0, 0, 0)` or `clip-path: inset(100%)`. The clipping check also skips text that a negative `text-indent` of 900px or more moves out of an icon button. It skips the label of an icon button when the icon shows, the button is about as wide as it is tall, and no part of the label shows.

The visual checks also skip positioned content that is at least 900px before the start of the page, such as `left: -9999px`. This is a common way to hide text for screen readers, and a user cannot scroll to it. A closed drawer just outside the viewport still fails, because the check cannot tell it from a layout error.

A skip link can wait outside the viewport until it has focus. The `viewport-bounds` check skips a positioned link to a page fragment, such as `href="#main"`, while the link is fully outside. It skips a link with `href="#"` only when a CSS rule changes the link on focus. Check the link again after it receives focus.

A closed drawer can also wait outside the viewport. The check skips a positioned box that is fully outside when its transform moves it by its own width or height, when a CSS rule for another state, such as `.drawer.open`, moves it, or when it waits exactly at the edge of the window and has a transition for its position. A rule for hover, focus, or another screen size does not count. It also skips an empty box that paints nothing and is fully before the page, such as the glow of a loading bar, and the empty edge of a grid with a negative margin. Check the drawer again after it opens.

A table cell that contains only a number must show its digits at the right content edge. A number is one amount, percentage, or time, such as `1,200`, `($1,200)`, `¥1,200`, `12.5%`, or `10:30`. Dates, version numbers, IP addresses, phone numbers, and rows of 11 or more digits, such as a card number, are not numbers in this check. When fewer than half of the values in a column are numbers, or exactly half, the check skips the column. It also skips a column that only counts the rows, a column of years, and a column whose heading names an identifier, such as Version, Release, ID, Code, Default, or Section. A value that starts with a zero, such as `012`, is a code. The check measures where the digits paint, so `align="right"`, a right-aligned child, and a flex end child pass. When the digits fill the cell width, the check uses the declared alignment of the blocks that hold them.

The `tabular-numbers` check applies to `data-ui-number` values and numeric table cells. It measures the digits 0 to 9 in the font, font features, and letter spacing that paint each number. Equal widths pass, also without `font-variant-numeric: tabular-nums`. Different widths fail, also with that declaration, for example when the font has no tabular figures. The result applies to the fonts in the checked browser. A system font can have different digit widths on a different platform.

You can also use `controlContainers` in the policy to select existing button containers.
See [example styles](examples/ui.css).

### Check existing layout groups

Use `controlGapRules` to set a different minimum gap for a group. Each rule selects the group and sets `minGap` in CSS pixels. For example, a segmented control can use 2 px while other groups keep the default 8 px.

```json
{ "controlGapRules": [{ "selector": ".segmented-control", "minGap": 2 }] }
```

Each button belongs to its nearest group selected by a rule or marked with `data-ui-actions`.
When more than one rule matches a group, the first rule applies. Other groups use `minControlGap`.

The gap is measured between the edges that people can see. A button without a background, border, or shadow is measured from its label or icon, so its padding counts as part of the gap. Buttons that overlap always fail.
A minimum of 0 allows shared edges. Overlapping buttons still fail.

Use `alignmentRules` to check alignment in existing groups. Each rule selects a group, the items in it, and the horizontal edge or center to compare.

```json
{ "alignmentRules": [{ "selector": ".project-summary", "itemSelector": ".title, .details", "alignment": "start" }] }
```

The first rule that matches a group supplies its alignment and item selectors. Nested groups own their items. Groups can still use `data-ui-align` and `data-ui-align-item` without a policy rule.

## Text contrast of symbols and empty fields

A symbol, such as `☆` or `✓`, must have a contrast of at least 3:1 when it is the only content of a control, or when it has a `title`, an `aria-label`, or `role="img"`. An icon font can draw an icon for a private character, or for a word such as `help`. The check measures such an icon when it is the only content of a control. Other symbols are decoration, such as a separator or an arrow beside text. The check skips them and emoji. An empty field is checked with its text color. A transparent field is skipped.

The `control-state` check fails an `aria-label` on an empty element without a role, because a screen reader can skip it. It ignores the attribute when the element has text, because a screen reader reads this text.

The `label-consistency` check ignores a keyboard shortcut beside a label, such as `Search ⌘K`. It also ignores a visible label without letters or digits, such as `←`, when the comparison has no clear result. The label of an open tree or menu item does not include the labels of the items inside it.

Text that shares its place with a transparent box, or that leaves a box a little, is measured against each color behind it. It passes when it is readable on all of them, and it fails when it is readable on none. The same rule applies to a heading on a highlighter stroke, which is a `::before` or `::after` box with one color behind the text. Text with a shadow passes when it is readable on the shadow and beside it. Other text with a strong shadow stays unresolved. On a page that is wider than the window, text that a user can scroll to sideways is also measured. A glow on a layer with a negative `z-index` does not change text on an opaque card. A thin line of an SVG chart can go behind one letter of a label. The label passes when the other letters are readable. Text with `mix-blend-mode: multiply` is measured in the darker color that the browser paints. A background image that sits beside the text, such as the arrow of a select, does not prevent the measurement when CSS gives its width in pixels. A background image of one or two pixels, such as the border of a table, does not count as a background.

Gradient text passes when all colors of the gradient meet the required ratio, and it fails when none of them do. Other gradient text stays `unresolved`.

## Text contrast over images and gradients

Some text has a background with no single computed color, such as a gradient, an image, a pseudo-element, or an overlapping layer. For this text, the page check captures the pixels under the glyphs and compares them with the text color. Text passes when 98% of its glyph pixels meet the required ratio. It fails when 10% or more are below it, both under and beside the glyphs. The finding gives the colors at that point.

Some text has a painted color that is different from its computed color: gradient text, text under a pale layer, and text in a faded box that has its own background. For this text, the check makes a larger capture and reads the color inside the solid parts of the glyphs. Gradient text fails when 25% of these parts are below the required ratio. It also fails when two letters side by side, or a quarter of a short word, are mostly below it. It passes when 90% of these parts meet the ratio, or when most of each letter meets it. Other text of this type fails when half of these parts are below the ratio, and it passes when 98% meet it. It also passes when 90% meet it and the other parts have a contrast of at least 3:1. Text with an outline in another color passes when it is readable on the outline and beside it. It also passes when 90% of both parts meet the ratio and the other parts have a contrast of at least 3:1. A soft glow in the text color, with a total strength of 50% or less, is a decoration. The check measures the text without it.

A lazy image below the window has not started to load. When it is behind text that needs a measurement, the check loads it first and waits up to 1.5 seconds.

A translucent panel can have a background that moves or is blurred. The check calculates the contrast on this panel over black and over white. The text passes when it is readable for each color between them, and it fails when it is readable for none. When the text fails, the finding gives the better of the two results. Other text on the panel is measured from pixels. The calculation also applies to a closed menu outside the window, and to a faded box without a background on the panel.

A fixed box and a box that scrolls can share the same place, such as a clear header on a banner or a page on a fixed photo. The check measures this text from pixels at the top of the page. Text below the first screen that has enough contrast with its computed background is not measured again. Text stays `unresolved` when a script has moved the fixed photo away from its place.

The check measures only the part of a text that shows. A cell can cut its text at an ellipsis, and a fixed bar or a frozen column can cover a part of it. When the page or a scroll region can move the text away from the bar or the column, the check uses the background that the text then has. Text stays `unresolved` when it cannot move away and no part of it can be measured.

A grayscale filter on a box changes the text and the solid background in the same way. The check calculates the contrast of the two gray colors. SVG text with an `opacity` of its own is measured with this opacity.

A page can draw a part late and move the text during the captures. The check then measures the text again at its new place.

A pale shape can move slowly behind text without a panel. The text gets a result when it is readable, or hard to read, on each shade that the captures show. A background that visibly changes its color during the captures stays `unresolved` when the text is readable at that time. The check cannot see a slower change.

A pattern can put small spots behind text. The text passes when less than 10% of it is on spots with low contrast, at least two thirds of the letters do not touch them, and no two letters side by side are mostly on them.

A background can change color in an endless animation. The check measures the text on each color of this animation. It fails when the text is hard to read on one of them, and the finding gives the worst color.

The backdrop of an open modal dialog changes the colors of the page behind it. The check measures this text as it looks after the dialog closes. It recognizes a modal `<dialog>` and an element with `role="dialog"` or `role="alertdialog"` and `aria-modal="true"`. It also recognizes a popup without these attributes, when its layer covers the window, dims the page, and has a button, a link, or a field. The box that dims the page can also be an empty box directly below this layer. When such a dialog has empty focusable elements at both ends that return the focus, a hidden page behind it needs no keyboard review.

A field that a user can type in fails when its text has the color of its own solid background. A user cannot see the text that they type. A link or a button with words also fails when it has the color of a page without a background and is in the tab order. A placeholder in a scrolling row with faded ends is measured as it looks in the part without the fade.

The contrast check measures text in each script. This includes scripts with letters that join, such as Arabic. The check also measures text that a panel can scroll into view, including when the panel is in a card that hides its overflow. The check skips a symbol that a style rule adds before the start of a scroll region, because a user cannot scroll to it. Text that is scrolled out of a panel has no pixels. The same is true for text under a box that stays at the end of a scrolling row, such as an arrow, and for text under a heading that sticks to the edge of the panel. This text passes when all visible text of the same color in this panel passes. It fails when at least three visible texts of the same color are in this panel and all of them fail. A mask that fades the end of a row does not change the result. Text that another fixed bar hides fully is not measured. When a user can scroll a link out from under a heading that sticks to the top of the panel, the check uses the background that the link then has.

A page or a box can have a filter that changes its colors, such as `contrast(1.1)` or `hue-rotate(90deg)`. The check measures the colors that the filter paints. It can measure them when the filter keeps black as black and white as white, and the text is not see-through. Otherwise, the result stays `unresolved`.

A box can have a `drop-shadow` filter. The check measures the text when the box has a solid color behind all of the text. A gradient with one color, such as the background of a tooltip with an arrow, is also a solid color.

Placeholders and field values are measured in the same way as other text, also in a component with a shadow root. Text from `::before` and `::after` is measured when the check can calculate its place. When an opaque box covers a part of the text, the check measures the other part.

The check skips text that is not visible: transparent text and placeholders, placeholders of visually hidden fields, text with an opacity below 3%, and a skip link that waits in an empty clip or behind the page.

A text shadow with an opacity of 30% or less is measured as a part of the background. A single sharp shadow of up to 2 px on one side of the text is measured in the same way, because the other sides of the letters touch the background. Text with sharp shadows on several sides fails when it has too little contrast with these shadows and with the background beside them.

A script can fade text in. When text with low contrast is partly transparent, the check waits up to 1.5 seconds for the end of the fade and measures the text again. Text can also fade in and out without end. The check then measures the text at its faintest visible moment. The text passes when it is readable at this moment. If not, the check also measures the strongest moment. The text fails when it is not readable then. Otherwise it stays `unresolved`.

A table can have columns that stay in place while the other columns scroll under them. Text under such a column is not visible. When its own box has one solid color, the check compares the text with that color, because this is its background when a user scrolls it into view. Text that is not visible does not change the result of the text above it.

The result stays `unresolved` when the pixels cannot give a clear answer: text between those two limits, backgrounds that move fast, images that do not load, covered text, struck-through text, text with exactly the color of its background, other text shadows, strokes, other filters, other blend modes, and opacity below 18%. Text in child frames also stays `unresolved`. On slow pages, the measurement stops after about eight seconds, or shortly before the time limit of the page (earlier on a page with slow captures), and the remaining text stays `unresolved`. The measurement paints highlights over the text for a short time. For fields, a temporary style sheet changes the text color. The measurement does not change elements or layout. It changes the `loading` attribute of a lazy image behind the text for a short time.

## Text painted on other text

`text-overlap` reports two texts that paint in the same place, such as a label that runs into the value beside it. The check compares page captures with each text hidden, so it reports only text that is visible at the point where the two meet. It gives one finding for each pair of text blocks. One text must reach at least halfway into the other. A quarter of the letter height is enough when it covers more than the descenders of the upper text. Descenders that only reach the next line are not reported. Text in an open modal dialog is not compared with the text behind it. Text that its box cuts to less than 4 pixels is a clipping finding, not an overlap. If the page moves its texts during the check, the check looks at the page a second time.

The check does not report tight lines within one text block, text behind an opaque background, or an exact copy of the text in the same place. A copy can have several colors, such as a heading with one word in a gradient. It does not measure rotated text, SVG text, text below 20% opacity, text that moves, or text in child frames. On slow pages, it stops after about three seconds.

## Focus indicator checks

A `focus` entry in an interaction plan checks that keyboard focus changes a painted style on the control or on its `::before` and `::after` content. A style change that paints nothing is not an indicator. Examples are a border color on a side with zero width or style `none`, a text color or decoration on a control without text or an inline SVG, and a change between two transparent colors. An outline or an outer box shadow on the control must have part of its ring inside the overflow and paint clips of its ancestors. A partly clipped ring counts as an indicator. Rings on pseudo-elements are not checked against clips. When no indicator is found, the `focus-visible` check is unresolved and needs visual review.

## Automatic tooltip checks

A button without a visible text label must have a linked text tooltip. Otherwise the check reports `icon-button-tooltip`. Visible text includes generated `::before` and `::after` text on the button and its descendants. A label must contain a letter or a digit. Icon-font glyphs in the Unicode Private Use Area and symbols, such as `✕`, are not labels.

Words that CSS adds to a link or a button, such as `a::after { content: "Edit this page" }`, are part of its accessible name. Symbols, such as `§`, are also part of it. The characters of an icon font are not.

A button that is at least 96 px wide and 96 px high is a clickable area, such as a card, a video cover, or a drop zone. It does not need a tooltip, but it still needs an accessible name.

CLI and `checkUrl` scans open declared tooltips on hover and keyboard focus. They check the rendered page in each open state and check Escape dismissal and focus retention. While the hover tooltip is open, they resize to the other configured viewports. A tooltip can close on resize; if it stays open, it must fit. Resize findings retain the actual screen size. A problem that the page also has without the open tooltip is reported once for each screen size and color scheme.

Triggers are discovered through `aria-describedby` references to existing `role="tooltip"` elements, or through `data-ui-tooltip` IDs. A `data-ui-tooltip` target can be created when the tooltip opens. Scans use hover, Tab, and Escape; they do not click triggers or submit forms. Explicit tooltip plans take priority for their triggers. Automatic discovery runs after the supplied interaction plan, on the resulting page state.

`accessibilityCoverage.tooltips` lists automatically checked triggers and unmeasured cases. Native `title` tooltips, disabled or unreachable triggers, triggers in open shadow roots, duplicate IDs, and tooltip elements without a visible declared trigger are reported as unmeasured. Tooltip IDs resolve in the trigger's own document or shadow root. Scans check at most 100 declared tooltip relationships per page. These coverage limits alone do not change the exit code. An already-open tooltip has an unresolved opening check and exits with code `1`. Tooltips that fail to open on hover or focus, or fail to close on Escape, produce findings.

If a trigger adds `aria-describedby` only while its tooltip is open, select the trigger in an explicit interaction plan and omit the tooltip selector.

```json
{ "tooltips": [{ "trigger": "#about-requests" }] }
```

The scan follows `aria-describedby` after hover and keyboard focus. Each opening must name exactly one visible `role="tooltip"` element with text. Its ID can change on each opening. Escape must hide the tooltip and keep focus on the trigger. Other triggers still use the normal checks.

Use this plan with `checkInteractions`, `checkUrl`, or the CLI `--interactions` option. `checkPage` and `expectUI` remain passive. Open the tooltip in your test before calling them. Child frames still need separate checks.

While the pointer is over a trigger, an open custom tooltip and an active HTML `title` produce a `native-tooltip-conflict` finding. The check reads the title on the hovered element or its nearest ancestor with a title. Like the browser, it follows slots and shadow hosts to find that ancestor. An explicit empty `title` stops inheritance. For a custom hover label without `role="tooltip"`, set `data-ui-tooltip` to the label ID and call `checkPage` or `expectUI` while the label is open.

## Control content insets

Buttons and custom dropdown controls are checked by default. Their visible text and DOM icons (`svg`, `img`, and `canvas`) need at least 8 px from the inner left and right borders. The check uses rendered text ranges and icon boxes, including transformed and absolute content. It does not require contract attributes. It does not apply to general containers.

The check needs an edge that people can see: a background, border, or shadow on the control, on its content, or on a container with the same edge. A text button without these has no edge, so it needs no inset. If the button gets a background on hover, check the hover state with an interaction plan.

Native select arrows and labels, native input content, CSS images, generated content, and clipped content cannot be fully measured by this check. `controlContentCoverage.unmeasured` lists these limits. CLI text reports show them, and `expectUI` saves a coverage attachment. An unmeasured item is not a spacing pass; it needs visual review. Coverage limits alone do not change the exit code.

Use a DOM icon to make arrow spacing measurable. A matching `contentInsetRules` entry replaces the automatic check for that control and can set component-specific edges and minimums. Existing `content-inset` exceptions also apply to automatic findings.

## Control labels that leave the control

A label can wrap to more lines than a fixed-height button can hold. The text then paints past the top or bottom of the button. This gives a `content-overflow` finding on the control. The check applies to buttons and custom dropdown controls that paint a background, border, or shadow. It does not check clipped labels, badges with absolute positions, or popups inside the control. Clipped labels belong to the `content-clipping` check.

## Icon and label gaps

Buttons are checked by default for the space between a DOM icon (`svg`, `img`, or `canvas`) and the visible label text on the same line. The default minimum is 4 px. Set `minControlContentGap` in `ui-policy.json` to change it. The value must be a finite, nonnegative number of CSS pixels.

The check measures from the rendered icon box to the painted label glyphs, with a 0.1 px tolerance. A space character between the icon and the label counts as part of the gap. Leading icons, trailing icons, right-to-left layouts, negative margins, transforms, and open shadow roots affect the measurement. An icon that overlaps the label gives a negative gap.

Icon-only buttons, hidden icons, and visually hidden labels are not checked. An icon above or below its label is not checked. CSS images and generated content are not measured.

The check does not compare a label with a picture that spans it, such as text on a video thumbnail or a count on a bell icon.

A `control-content-gap` finding names the button, the icon as the related element, the measured gap, and the minimum.

## Custom content insets

Use `contentInsetRules` in `ui-policy.json` to check the space between a component's inner edges and selected content. The default list is empty. Controls still receive the automatic check described above.

```json
{
  "contentInsetRules": [
    {
      "selector": ".sidebar-row",
      "contentSelector": ".icon, .label",
      "insets": { "left": 8, "right": 8 }
    }
  ]
}
```

The first rule whose `selector` matches a container applies. `contentSelector` selects descendant element boxes. A nested container that matches the same selector owns its own content. Hidden content and selectors with no visible matches are skipped. Raw text nodes and pseudo-elements are not measured; wrap text in an element if it needs this check.

Choose physical edges from `left`, `top`, `right`, and `bottom`. Values must be finite, nonnegative CSS pixel minimums. Omitted edges are not checked. The rule measures rendered distances from inside the border, with a 0.1 px tolerance. Borders do not count as padding. Transforms and absolute positions affect the measurement. In a container that scrolls, the check measures from the edges of the full scroll area, so the scroll position does not change the result. The browser rounds the scroll size to whole pixels, so a scrolling axis has a 0.5 px larger tolerance. The `control-inset` check uses the same measurement.

A `content-inset` finding names the content element, its container, the failing edge, the measured distance, and the configured minimum. This rule does not change the existing `control-inset` check.

## Optional icon sizes

Use `iconSizeRules` in `ui-policy.json` to require specific sizes for selected icons. The default is an empty list. No icon-size checks run until you add a rule.

```json
{
  "iconSizeRules": [
    { "selector": ".sidebar-row .icon", "sizes": [18] },
    { "selector": ".toolbar .icon", "sizes": [16, 20] }
  ]
}
```

The first rule whose `selector` matches a visible element applies. Each size is a positive, finite CSS pixel value for a square icon. Both rendered dimensions must match the same allowed size, with a 0.1 px tolerance. A list of `[16, 20]` allows 16 by 16 px or 20 by 20 px, not 16 by 20 px.

The check measures element boxes, including borders and transforms. It works with selected SVG, image, and HTML elements. It does not measure the artwork inside an SVG view box or a pseudo-element. Hidden elements and selectors with no visible matches are skipped. Do not select rectangular icons unless they must use a square box.

An `icon-size` finding includes the measured width and height and the configured sizes. Icon sizes do not change the minimum control hit area. An 18 px icon can sit inside a larger button.

## Broken images

A visible `img` whose file does not load gives an `image-loading` finding with the image URL. The browser shows a broken-image icon or the alternate text in its place. When the alternate text is empty, the browser shows nothing. The check reports such an image when CSS or its attributes give it a size of at least 12px. It also reports an AVIF, JPEG, PNG, SVG, or WebP file from the same site without a size. It cannot find a failed inline image that has only a CSS size, because the browser removes this size. Lazy images that have not started to load, images without a source, hidden images, tracking images of 1px or 2px, and CSS images are not checked.

An `image-distortion` finding means that an `img` box stretches or squashes a photo or other raster image by more than 10%. This often occurs when CSS sets both dimensions without `object-fit`. SVG files, images that are absolutely positioned as a background, images with `alt=""`, images inside `aria-hidden="true"`, and images with an unknown format are not checked.

## Clipped text

`content-clipping` reports text that an `overflow` or paint clip cuts. Above and below the text, the check measures the painted glyphs. A tight line height can clip the empty space in a line without a finding, but a cut capital, accent, or descender fails. When the same container cuts an element and the content inside it, the check reports the outer element only. The check uses the full line box for rotated text, vertical writing, underlined text, SVG text, and generated text. The check cannot read the text of a CSS counter, such as a line number. This text passes when it stays inside the box of its element and no container cuts this box. Otherwise it stays `unresolved`.

The check skips text that is inside `aria-hidden="true"` and has no visible part, such as a carousel slide that waits outside its frame. It still reports a slide that shows only part of its text.

A banner can wait outside its page until a script moves it in. The check skips the banner when a CSS transform moves it by its own size or more. It also skips a label for screen readers that an empty `clip-path` polygon hides.

A user can drag a timeline or a map to see its other parts. The check skips text that such a surface cuts at its edge. The surface must turn off the panning of the browser on that axis with `touch-action`, and an inline style must move the content. A smaller box inside the surface can still cut text.

A box can grow in an animation to show its text letter by letter. While the animation changes the size of the box, the check does not use this box to find cut text. It still uses the boxes around it.

The rows of a wheel, such as a date picker, are cut on purpose. The check skips them when the wheel has `role="listbox"`, its style moves the rows, and the row with `aria-selected="true"` is fully in view. The contrast of these rows is measured without the layers that fade them.

A closed section, such as an accordion panel, has no height or no width. The check skips its text when a CSS rule for an open state, or a size transition, shows that the section opens. The open state can also be on a box around the section, such as `.row.open > span`. A box without a size and without this evidence still fails. The check also skips text that a scrollbar drawn by a script brings into view. This scrollbar needs `role="scrollbar"` or a class name that contains `scrollbar`, and it must be at the edge of the clipping box. A skip button that has almost no size until it has focus is also skipped, when a focus style gives it a size.

A logo can be a background picture with text for screen readers. The check skips this text when the box of the picture hides all of it. It still reports text that is cut in front of a picture.

A box can show only an icon until the pointer is on it. The check skips the hidden text when a CSS rule for `:hover` makes the box large enough for this text. It reports the text when the open box is still too small, or when the closed box cuts only a part of the text.

When nested containers cut the same text, you get one finding. It gives the largest cut on each edge and names the container that cuts the most.

## Broken text

`broken-text` reports text that a program put on the page by mistake:

- `[object Object]` and `[object Promise]`
- A failed number with a currency sign, a percent sign, or a separator, such as `$NaN`, `undefined%`, and `NaN:NaN`
- `Invalid Date` in a `time` element or a table cell
- Text with the wrong encoding, such as `Weâ€™re`, and the replacement character `�`

The check reads visible text, placeholders, button labels, and field values. It skips code, and it accepts a bare `NaN`, `undefined`, or `null`, which can be a term in documentation.

## Check full-image previews

Use `fullImageSelectors` to select visible `img` elements that must show the full image.
For example, set `"fullImageSelectors": [".asset-preview img"]` in `ui-policy.json`.
The default list is empty. Leave intentionally cropped thumbnails out of the list.

The check uses the loaded image dimensions, the content box, `object-fit`, and
`object-position`. It checks for image content outside a rectangular overflow
or paint clip on the image or an ancestor. A finding identifies the edge,
the cut in CSS pixels, and the clipping ancestor when applicable. A cut of 1 px
or less is within tolerance. The browser applies the overflow of `html`, or of
`body` when `html` overflow is visible, to the viewport. That overflow does not
crop images or clip text, because the viewport can scroll.

Check the preview after the image loads. Unavailable image dimensions, masks,
clip paths, mixed overflow modes on an image, and transforms that prevent
rectangular measurement produce unresolved findings. The check does not measure
rounded corners, obstruction by other elements, or cropping inside the source
artwork. It skips hidden and unmatched images. Use a browser assertion if the
state must include a particular image.

## Check the gap between two elements

Use `layoutSeparationRules` to check the order and gap between two parts of
a component. For example, require the caption to sit below the artwork and
within 8 px of it:

```json
{
  "layoutSeparationRules": [
    {
      "selector": ".card",
      "before": ".artwork",
      "after": ".caption",
      "axis": "vertical",
      "minGap": 0,
      "maxGap": 8
    }
  ]
}
```

The default list is empty. Each rule applies to each matching group with
visible content. Both endpoint selectors must match one distinct visible
element in the group. Elements in nested matching groups belong to those groups.
Missing or ambiguous endpoints produce an unresolved finding. Select the parent
state where both parts are required if a part is intentionally absent in other states.

The check measures the gap between rendered boxes in CSS pixels, from top to
bottom for `vertical` and in the group's text direction for `horizontal`.
Overlap or reversed order gives a negative gap. Set `minGap` to zero to allow
edges to touch. Leave out `maxGap` to check only the minimum. The tolerance is
0.1 px. Other spacing and alignment checks still apply.

## Open a portal from a shadow component

A named state can act on an element inside an open shadow root. Use a CSS
selector that matches one element across the main document and its open shadow
roots. The ready selector can name a dialog or popover that the action opens
in the main document.

```json
{
  "states": [{
    "name": "Preview open",
    "action": "click",
    "selector": "#open-preview",
    "ready": { "selector": "#preview" }
  }]
}
```

## Stable bounds after an action

Add `stableBounds` to a named interaction state to check if a change moves or resizes an element. For example, check a revision count when it changes from 9 to 10.

```json
{
  "states": [{
    "name": "Increase revision count",
    "action": "click",
    "selector": "#increase",
    "ready": { "selector": "#revision-count", "expectedText": "10" },
    "stableBounds": [
      { "selector": "#revision-count", "properties": ["width"] },
      { "selector": "#increase", "properties": ["x"], "tolerance": 0.5 }
    ]
  }]
}
```

Each selector must match one visible element before the action. Stable bounds selectors can match elements in open shadow roots. Lintapple compares its rendered bounds before the action and after the ready condition. Use a ready condition that indicates the end of any transition you want to exclude. The default properties are `width` and `height`. The default tolerance is 1 CSS pixel. The `x` and `y` properties are relative to the viewport, so scrolling can change them.

## Development

All source, tests, examples, and build scripts use strict TypeScript. Run `npm ci`, then:

```sh
npm run typecheck
npm test
npm run test:playwright
npm run demo
```

`npm run build` writes JavaScript, source maps, type declarations, and demo assets to `dist/`.
The package exports built JavaScript and generated types for `lintapple` and `lintapple/playwright`.
Node.js users do not need a TypeScript loader. Run `npm run release:build` to prepare the demo and package for release.

`npm run demo:check` saves the local demo matrix in `test-results/demo-matrix.json`. Page and specimen diagnostics stay in `test-results/demo-ui.json` and `test-results/demo-specimens.json`. Tests with `LINTAPPLE_ORIGIN` save external evidence in `test-results/production-matrix.json`.

Run `npm run demo:record` to update the saved `demo/reports.json` snapshot. This command runs all demo tests and replaces the snapshot only after every test passes. It requires local checks without `LINTAPPLE_ORIGIN`. Failed checks leave the saved snapshot unchanged.

Functions sent to the browser must define their values inside the function or receive them as arguments. They cannot use imported values, values from an outer scope, or captured context such as module `this` and `import.meta`. `npm test` checks concrete functions at `.toString()` calls in the compiled JavaScript. It also checks direct Playwright `evaluate`, `evaluateHandle`, `waitForFunction`, and `evaluateAll` calls in the TypeScript source, before type imports are erased. Browser APIs remain available.

The guard uses Playwright method declarations to distinguish browser calls from unrelated methods. It cannot trace callback parameters through wrappers. Keep a direct checked call for each browser function so the guard can inspect its definition.

## License

MIT. See [LICENSE](https://github.com/gholtzap/lintapple/blob/main/LICENSE).
