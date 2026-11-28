import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Envelope } from '../../src/cli/output.ts';
import { run } from '../../src/cli/run.ts';
import type { SourcePage } from '../../src/core/ir.ts';
import { runTool } from '../../src/core/process.ts';
import { validateEngineRun, validateIr } from '../../src/core/schema.ts';
import { forge, forgeFile, LAYOUT_TRUTH } from '../forge/index.ts';
import { capture, tempDir } from '../helpers.ts';

// 回合 055 的鍛造 PDF 檢查（ADR-0144 第 8 項）：跟 tests/engine/docling.test.ts 同樣的檢查，換成評估的引擎。
// 平常的 CI 跳過；`.github/workflows/xberg-eval.yml` 裝好引擎、設 TOME_EVAL_HOME 之後才跑。
// Docling 那份要求的是「Docling 過的檢查 Xberg 也要過」，所以兩邊的檢查要一致；改那邊時這裡跟著改。
const home = process.env['TOME_EVAL_HOME'];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

function json(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

describe.skipIf(home === undefined)('the evaluated engine on a forged PDF', () => {
  it('writes source pages that pass tome-ir/1', { timeout: 900_000 }, async () => {
    const root = home ?? '';
    const session = () => capture({ env: { ...process.env, TOME_HOME: root }, tool: runTool });
    expect(await run(['add', await forgeFile('blocks', tempDir()), '--as', 'blocks'], session().io)).toBe(0);

    const extracted = session();
    const code = await run(['extract', 'blocks', '--json'], extracted.io);
    const { data, findings } = JSON.parse(extracted.stdout()) as Envelope;
    // 失敗時要看得到原因：這是合成 PDF，訊息裡也沒有書本文字。
    console.log(JSON.stringify(findings));
    expect(code).toBe(0);
    expect(data).toMatchObject({ pages: 2, failed: 0 });

    const files = filesUnder(join(root, 'books', 'blocks', 'ir', 'source'));
    const pages = files
      .filter((path) => /p\d{4}\.json$/.test(path))
      .sort()
      .map((path) => {
        const checked = validateIr(json(path));
        expect(checked.ok).toBe(true);
        return json(path) as SourcePage;
      });
    expect(pages.map((page) => page.page)).toEqual([0, 1]);

    const { truth } = await forge('blocks');
    for (const page of pages) {
      console.log(JSON.stringify(page.blocks.map((block) => [block.role, block.text.slice(0, 24)])));
      expect(page.blocks.every((block) => block.spans.every((span) => span.page === page.page))).toBe(true);
      const found = page.blocks
        .flatMap((block) => block.table?.cells.map((cell) => cell.text) ?? [block.text])
        .join(' ')
        .replace(/\s+/g, ' ');
      for (const text of truth.text?.[page.page] ?? []) expect(found).toContain(text);
      const table = page.blocks.find((block) => block.role === 'table')?.table;
      expect(table).toMatchObject({ rows: 4, cols: 4 });
    }

    const record = files.find((path) => path.endsWith('engine.json')) ?? '';
    expect(validateEngineRun(json(record)).ok).toBe(true);
  });

  it('assembles the forged layouts in reading order', { timeout: 900_000 }, async () => {
    const root = home ?? '';
    const session = () => capture({ env: { ...process.env, TOME_HOME: root }, tool: runTool });
    expect(await run(['add', await forgeFile('layout', tempDir()), '--as', 'layout'], session().io)).toBe(0);
    const extracted = session();
    const code = await run(['extract', 'layout', '--json'], extracted.io);
    console.log(JSON.stringify((JSON.parse(extracted.stdout()) as Envelope).findings));
    expect(code).toBe(0);

    const checked = validateIr(json(join(root, 'books', 'layout', 'ir', 'document.json')));
    expect(checked.ok).toBe(true);
    if (!checked.ok || checked.value.layer !== 'document') return;
    const { blocks, pages } = checked.value;
    console.log(JSON.stringify(blocks.map(({ role, flow, text }) => [role, flow, text.slice(0, 24)])));
    console.log(JSON.stringify(pages));
    expect(pages.map(({ status }) => status)).toEqual(['ok', 'ok', 'ok']);

    const flow = blocks.find(({ text }) => text.startsWith('Alpha opening'));
    const positions = LAYOUT_TRUTH.flow.map((phrase) => flow?.text.indexOf(phrase) ?? -1);
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    const aside = blocks.filter((block) => block.flow === 'aside').map(({ text }) => text.slice(0, 20));
    expect(aside.join('\n')).toContain(LAYOUT_TRUTH.columnBox);
    expect(blocks.some(({ text }) => text.startsWith(LAYOUT_TRUTH.dropCap))).toBe(true);
    expect(blocks.find(({ table }) => table !== undefined)?.table?.rows).toBe(LAYOUT_TRUTH.tableRows);
  });
});
