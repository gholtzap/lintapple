import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { assertProcessError } from './assert-process-error.js';

const execute = promisify(execFile);
type Record = { args: string[]; stdout: string; stderr: string; code: number };

/** Runs the source command in one project and keeps each result as evidence. */
export function sourceRunner(cwd: string) {
  const records: Record[] = [];
  return {
    async run(cli: string, args: string[], expectedCode: number): Promise<Record> {
      let result: { stdout: string; stderr: string; code: number };
      try { result = { ...await execute(process.execPath, [cli, ...args], { cwd }), code: 0 }; }
      catch (error) { assertProcessError(error); result = { stdout: error.stdout, stderr: error.stderr, code: Number(error.code) }; }
      const record = { args, ...result };
      records.push(record);
      assert.equal(result.code, expectedCode, result.stdout + result.stderr);
      return record;
    },
    async save(name: string): Promise<void> {
      await mkdir('test-results', { recursive: true });
      await writeFile(`test-results/${name}.json`, JSON.stringify({ environment: { node: process.version }, records }, null, 2));
    },
  };
}
