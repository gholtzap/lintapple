import { test } from 'node:test';
import type { SourceReport } from '../src/source.js';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sourceRunner } from './source-runner.js';

test('source command checks real design rules and reports incomplete coverage', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'lintapple-source-rules-'));
  const source = sourceRunner(cwd);
  const run = (args: string[], expectedCode: number) => source.run(resolve('dist/bin/lintapple.js'), args, expectedCode);
  try {
    await cp(resolve('examples/source'), cwd, { recursive: true });
    // The example and this repository use the same ESLint, parser, and rule versions.
    await symlink(resolve('node_modules'), join(cwd, 'node_modules'), 'junction');
    const before = await readFile(join(cwd, 'src/bad.tsx'), 'utf8');
    const config = await readFile(join(cwd, 'eslint.config.mjs'), 'utf8');
    // ESLint's notice for an ignored file is a coverage gap, not a design finding.
    const mixed: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', 'src/theme.css', '--json'], 0)).stdout);
    assert.deepEqual(mixed.findings, []);
    assert.ok(mixed.skipped.some(file => file.path === 'src/theme.css'));
    assert.match((await run(['source', 'src/good.tsx', 'src/theme.css'], 0)).stdout, /Skipped src\/theme.css/);
    const mixedBad: SourceReport = JSON.parse((await run(['source', 'src/bad.tsx', 'src/theme.css', '--json'], 1)).stdout);
    assert.ok(mixedBad.findings.length && mixedBad.findings.every(f => f.filePath === 'src/bad.tsx'));
    await run(['source', 'src/theme.css'], 2);
    await writeFile(join(cwd, 'ignoring.mjs'), `import base from './eslint.config.mjs';\nexport default [...base, { ignores: ['src/good.tsx'] }];`);
    const ignored: SourceReport = JSON.parse((await run(['source', 'src/bad.tsx', 'src/good.tsx', '--config', 'ignoring.mjs', '--json'], 1)).stdout);
    assert.ok(ignored.skipped.some(file => file.path === 'src/good.tsx'));
    assert.ok(ignored.findings.every(f => f.filePath === 'src/bad.tsx'));
    await run(['source', 'src/good.tsx', '--config', 'ignoring.mjs'], 2);
    // An inline comment that names an unknown rule is a setup error, not a finding.
    await writeFile(join(cwd, 'src/unknown-rule.tsx'), "// eslint-disable-next-line shadcn/no-raw-color\nexport const A = () => <div className=\"bg-primary p-4\" />;\n");
    const unknownRule: SourceReport = JSON.parse((await run(['source', 'src/unknown-rule.tsx', '--json'], 2)).stdout);
    assert.equal(unknownRule.status, 'incomplete');
    assert.deepEqual(unknownRule.findings, []);
    assert.ok(unknownRule.errors.some(message => message.includes("src/unknown-rule.tsx:1:1 Definition for rule 'shadcn/no-raw-color' was not found.")));
    await rm(join(cwd, 'src/unknown-rule.tsx'));
    await rm(join(cwd, 'ignoring.mjs'));
    assert.equal(await readFile(join(cwd, 'src/bad.tsx'), 'utf8'), before);
    assert.equal(await readFile(join(cwd, 'eslint.config.mjs'), 'utf8'), config);
    // Both parsers enforce the same component contract through the installed CLI.
    const vue: SourceReport = JSON.parse((await run(['source', 'src/bad.vue', '--json'], 1)).stdout);
    assert.ok(vue.findings.some(f => f.ruleId === 'shadcn/no-restyle' && f.message.includes('px-8')));
    await run(['source', 'src/good.vue'], 0);
    // Select the app's entry point even when another stylesheet has more tokens.
    await writeFile(join(cwd, 'components.json'), JSON.stringify({ tailwind: { css: 'src/theme.css' }, aliases: { ui: './src/ui' } }));
    await writeFile(join(cwd, 'src/other.css'), '@import "tailwindcss"; @theme { --color-other: red; --color-another: blue; }');
    const selected: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', '--json'], 0)).stdout);
    assert.equal(selected.files[0].theme, 'src/theme.css');
    // Upstream fallback warnings must be visible in JSON and must not pass.
    await writeFile(join(cwd, 'components.json'), JSON.stringify({ tailwind: { css: 'missing.css' }, aliases: { ui: './src/ui' } }));
    const missingTheme: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', '--json'], 2)).stdout);
    assert.equal(missingTheme.status, 'incomplete');
    assert.ok(missingTheme.diagnostics.some(message => message.includes('missing.css')));
    await rm(join(cwd, 'components.json'));
    await rm(join(cwd, 'src/other.css'));
    await rm(join(cwd, 'src/theme.css'));
    const noTheme: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', '--json'], 2)).stdout);
    assert.ok(noTheme.errors.some(message => message.includes('No theme')));
    await writeFile(join(cwd, 'src/theme.css'), '@import "tailwindcss"; @theme { --color-primary: #21201c; }');
    await writeFile(join(cwd, 'src/syntax.tsx'), 'export function {');
    const syntax: SourceReport = JSON.parse((await run(['source', 'src/syntax.tsx', '--json'], 2)).stdout);
    assert.equal(syntax.status, 'incomplete');
    assert.ok(syntax.findings.some(f => f.fatal));
    await writeFile(join(cwd, 'src/unused.tsx'), 'const unused = <div className="bg-primary p-4" />;');
    await writeFile(join(cwd, 'alternate.mjs'), config.replace("rules: {", "rules: { 'no-unused-vars': 'error',"));
    await run(['source', 'src/unused.tsx', '--config', 'alternate.mjs'], 0);
    await writeFile(join(cwd, 'alternate.mjs'), config.replaceAll("'error'", "'warn'"));
    const warnings: SourceReport = JSON.parse((await run(['source', 'src/bad.tsx', '--config', 'alternate.mjs', '--json'], 1)).stdout);
    assert.ok(warnings.findings.every(f => f.severity === 1));
    await writeFile(join(cwd, 'eslint.config.mjs'), `export default [{files: ['src/**/*.tsx'], languageOptions: {parserOptions: {ecmaFeatures: {jsx: true}}}, rules: {'no-unused-vars': 'error'}}];`);
    const uncovered: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', '--json'], 2)).stdout);
    assert.equal(uncovered.status, 'incomplete');
    assert.deepEqual(uncovered.files, []);
    assert.ok(uncovered.skipped.length);
    await writeFile(join(cwd, 'eslint.config.mjs'), `export default [{ignores: ['src/**']}];`);
    await run(['source', 'src/good.tsx'], 2);
    await writeFile(join(cwd, 'eslint.config.mjs'), 'invalid configuration!');
    await run(['source', 'src/good.tsx'], 2);
    await rm(join(cwd, 'eslint.config.mjs'));
    await run(['source', 'src/good.tsx'], 2);
  } finally {
    await source.save('source-rules');
    await rm(cwd, { recursive: true, force: true });
  }
});
