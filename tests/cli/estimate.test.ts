import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import type { Envelope } from '../../src/cli/output.ts';
import { run } from '../../src/cli/run.ts';
import { usd } from '../../src/core/provider.ts';
import { openBookStore } from '../../src/core/store.ts';
import { addBlock, addSceneBreak, library, MODEL, setWorkspace, type Library } from '../helpers/library.ts';

// 文字都是合成 PDF 的假文字。這一輪不連網，所以每個流程都盯著 fetch。

function envelope(text: string): Envelope {
  return JSON.parse(text) as Envelope;
}

async function estimate(lib: Library, ...args: string[]): Promise<{ exit: number; output: Envelope; text: string }> {
  const { io, stdout } = lib.session();
  const exit = await run(['estimate', 'book', '--json', ...args], io);
  return { exit, output: envelope(stdout()), text: stdout() };
}

function codes(output: Envelope): string[] {
  return output.findings.map((item) => item.code);
}

function bookYaml(home: string): Record<string, unknown> {
  return parse(readFileSync(join(home, 'books', 'book', 'book.yaml'), 'utf8')) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('tome estimate (ADR-0103)', () => {
  it('shows the range, the model and the retention, without a network', async () => {
    const lib = await library();
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    expect(output.data).toMatchObject({ book: 'book', model: MODEL, units: 3, requests: 1, confirmed: false, retention_days: 29 });
    expect(output.data['low_usd']).toBeGreaterThan(0);
    expect(output.data['high_usd']).toBeGreaterThan(output.data['low_usd'] as number);
    const done = output.findings.find((item) => item.code === 'estimate.done');
    expect(done).toMatchObject({ level: 'info', params: { model: MODEL, units: '3', requests: '1' } });
    expect(output.findings.find((item) => item.code === 'estimate.retention')).toMatchObject({ level: 'info', params: { retention: '29' } });
    expect(codes(output)).not.toContain('estimate.retention_realtime');
    expect(codes(output)).not.toContain('estimate.retention_realtime_days');
    const { io, stdout } = lib.session();
    await run(['estimate', 'book'], io);
    expect(stdout()).toContain(
      '批次資料在供應商端最長保留 29 天；被供應商的安全系統標記的內容可能保留更久，以供應商的政策為準。',
    );
  });

  // 即時模式登記了最長 30 天，訊息說天數，不再只說以供應商的政策為準（ADR-0145，修改 ADR-0132 第 1 項）。
  it('gives the 30 days of real-time mode, and that flagged content may stay longer', async () => {
    const lib = await library();
    const { output } = await estimate(lib, '--realtime');
    expect(output.data).toMatchObject({ mode: 'realtime', retention_days: 30 });
    expect(codes(output)).not.toContain('estimate.retention');
    expect(codes(output)).not.toContain('estimate.retention_realtime');
    expect(output.findings.find((item) => item.code === 'estimate.retention_realtime_days')).toMatchObject({
      level: 'info',
      params: { retention: '30' },
    });
    const { io, stdout } = lib.session();
    await run(['estimate', 'book', '--realtime'], io);
    expect(stdout()).toContain(
      '即時模式的資料在供應商端最長保留 30 天；被供應商的安全系統標記的內容可能保留更久，以供應商的政策為準。',
    );
  });

  // Fable 是 Covered Model，供應商要求保留 30 天，批次也比 29 天長（ADR-0145）。
  it('gives Fable 30 days in batch mode too', async () => {
    const lib = await library({ config: 'translator_model: claude-fable-5-2\npii: [Forged Buyer]\n' });
    const { output } = await estimate(lib);
    expect(output.data).toMatchObject({ mode: 'batch', retention_days: 30 });
    expect(output.findings.find((item) => item.code === 'estimate.retention')?.params).toEqual({ retention: '30' });
  });

  it('counts the fallback model, which may get the same text', async () => {
    const lib = await library({
      config: `translator_model: ${MODEL}\nfallback_model: claude-fable-5-1\npii: [Forged Buyer]\n`,
    });
    const { output } = await estimate(lib);
    expect(output.data).toMatchObject({ model: MODEL, retention_days: 30 });
    expect(output.findings.find((item) => item.code === 'estimate.retention')?.params).toEqual({ retention: '30' });
  });

  // Opus 5.6 也是 Covered Model，當主模型或後備都是 30 天；Sonnet 5.6 不是，照批次的 29 天（ADR-0151）。
  it.each([
    { main: 'claude-opus-5-6', fallback: null, days: 30 },
    { main: MODEL, fallback: 'claude-opus-5-6', days: 30 },
    { main: 'claude-sonnet-5-6', fallback: null, days: 29 },
    { main: MODEL, fallback: 'claude-sonnet-5-6', days: 29 },
  ])('keeps a batch $days days with $main and the fallback $fallback', async ({ main, fallback, days }) => {
    const second = fallback === null ? '' : `fallback_model: ${fallback}\n`;
    const lib = await library({ config: `translator_model: ${main}\n${second}pii: [Forged Buyer]\n` });
    const { exit, output, text } = await estimate(lib);
    expect(exit).toBe(0);
    expect(output.data).toMatchObject({ mode: 'batch', model: main, retention_days: days });
    expect(output.findings.find((item) => item.code === 'estimate.retention')?.params).toEqual({ retention: String(days) });
    expect(text).toContain(`批次資料在供應商端最長保留 ${days} 天`);
  });

  it('says nothing about retention when there is nothing to send', async () => {
    const lib = await library();
    await estimate(lib);
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(lib.home, 'book');
    store.run("UPDATE unit SET state = 'DONE'");
    store.close();
    for (const mode of [[], ['--realtime']]) {
      const { output } = await estimate(lib, ...mode);
      const found = codes(output);
      expect(output.findings.find((item) => item.code === 'estimate.nothing')?.level).toBe('info');
      expect(found).not.toContain('estimate.retention');
      expect(found).not.toContain('estimate.retention_realtime');
      expect(found).not.toContain('estimate.retention_realtime_days');
    }
  });

  it('counts the units it sends and, apart, the units kept as they are (ADR-0111)', async () => {
    const lib = await library();
    addSceneBreak(lib.home);
    const { output } = await estimate(lib);
    expect(output.data).toMatchObject({ units: 3, kept: 1 });
    expect(output.findings.find((item) => item.code === 'estimate.done')?.params).toMatchObject({ units: '3', kept: '1' });
    const { io, stdout } = lib.session();
    await run(['estimate', 'book'], io);
    expect(stdout()).toContain('本次要送出 3 個翻譯單位（1 個請求、');
    expect(stdout()).toContain('另有 1 個翻譯單位不需翻譯，原樣保留。');
  });

  it('says in Chinese that it is an estimate, and keeps book text out', async () => {
    const lib = await library();
    const { io, stdout } = lib.session();
    await run(['estimate', 'book'], io);
    // 沒有試翻過的書，另一行說還沒校準，並提示可以試翻（ADR-0135）。
    expect(stdout()).toContain('估價尚未以這本書的實際用量校準');
    expect(stdout()).toContain('tome trial');
    expect(stdout()).toContain('保留 29 天');
    expect(stdout()).not.toContain('warden');
    expect((await estimate(lib)).text).not.toContain('warden');
  });

  it('warns about a missing budget, and asks for a confirmation', async () => {
    const lib = await library();
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(0);
    expect(output.findings.find((item) => item.code === 'estimate.no_budget')?.level).toBe('warn');
    expect(output.findings.find((item) => item.code === 'estimate.not_confirmed')?.level).toBe('info');
  });

  it('warns about an empty list of personal data (ADR-0099 item 21)', async () => {
    const lib = await library({ config: `translator_model: ${MODEL}\npii: []\n` });
    expect((await estimate(lib)).output.findings.find((item) => item.code === 'pii.empty')?.level).toBe('warn');
    setWorkspace(lib.home, `translator_model: ${MODEL}\npii: [Forged Buyer]\n`);
    expect(codes((await estimate(lib)).output)).not.toContain('pii.empty');
  });

  it('warns about an entry too short to match safely (ADR-0104 item 8)', async () => {
    const lib = await library({ config: `translator_model: ${MODEL}\npii: [Forged Buyer, Al]\n` });
    const { output, text } = await estimate(lib);
    expect(output.findings.find((item) => item.code === 'pii.too_short')).toMatchObject({
      level: 'warn',
      params: { entries: '2' },
    });
    expect(text).not.toContain('Forged Buyer');
  });

  it('keeps the budget in book.yaml, and says how much is left', async () => {
    const lib = await library();
    const { output } = await estimate(lib, '--budget', '12.5');
    expect(bookYaml(lib.home)['budget_usd']).toBe(12.5);
    expect(output.findings.find((item) => item.code === 'estimate.budget')?.params).toEqual({
      budget: '12.50',
      spent: '0.00',
    });
    expect((await estimate(lib)).output.data['budget_usd']).toBe(12.5);
  });

  it.each(['abc', '0', '-1', 'Infinity'])('refuses the budget %s', async (value) => {
    const lib = await library();
    const { exit, output } = await estimate(lib, `--budget=${value}`);
    expect(exit).toBe(2);
    expect(output.ok).toBe(false);
    expect(bookYaml(lib.home)['budget_usd']).toBeUndefined();
  });

  it('asks for a model, and refuses one that is not on the list', async () => {
    const missing = await library({ config: 'pii: [x]\n' });
    const { io, stderr } = missing.session();
    expect(await run(['estimate', 'book'], io)).toBe(2);
    expect(stderr()).toContain('translator_model');
    const unknown = await library({ config: 'translator_model: claude-nonexistent\n' });
    const other = unknown.session();
    expect(await run(['estimate', 'book'], other.io)).toBe(2);
    expect(other.stderr()).toContain('claude-nonexistent');
    expect(other.stderr()).toContain(MODEL);
  });

  it('asks to run tome extract first', async () => {
    const lib = await library({ extract: false });
    const { io, stderr } = lib.session();
    expect(await run(['estimate', 'book'], io)).toBe(2);
    expect(stderr()).toContain('tome extract book');
  });

  it('exits 2 for a book it does not know', async () => {
    const lib = await library();
    expect(await run(['estimate', 'nope'], lib.session().io)).toBe(2);
    expect(await run(['estimate'], lib.session().io)).toBe(2);
  });

  it('stops at a rule pack that cannot be trusted', async () => {
    const lib = await library();
    const dir = join(lib.home, 'systems', 'generic');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'pack.yaml'), 'schema: [');
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(1);
    expect(codes(output)).toContain('pack.invalid_yaml');
    expect(codes(output)).not.toContain('estimate.done');
  });
});

describe('--confirm (ADR-0103)', () => {
  it('needs a budget', async () => {
    const lib = await library();
    const { exit, output } = await estimate(lib, '--confirm');
    expect(exit).toBe(1);
    expect(output.findings.find((item) => item.code === 'estimate.no_budget')?.level).toBe('fail');
    expect(output.data['confirmed']).toBe(false);
  });

  it('records the confirmation, and remembers it', async () => {
    const lib = await library();
    const { exit, output } = await estimate(lib, '--budget', '100', '--confirm');
    expect(exit).toBe(0);
    expect(codes(output)).toContain('estimate.confirmed');
    expect(output.data['confirmed']).toBe(true);
    const later = (await estimate(lib)).output;
    expect(later.data['confirmed']).toBe(true);
    expect(codes(later)).not.toContain('estimate.not_confirmed');
    // 既有的 `book.db` 的確認記在這個名字底下，改了名字就全部失效。
    const store = openBookStore(lib.home, 'book');
    const stages = store.all<{ name: string }>('SELECT name FROM stage').map(({ name }) => name);
    store.close();
    expect(stages).toContain('estimate');
  });

  it('refuses an estimate over the budget, and records nothing', async () => {
    const lib = await library();
    const { exit, output } = await estimate(lib, '--budget', '0.000001', '--confirm');
    expect(exit).toBe(1);
    expect(output.findings.find((item) => item.code === 'estimate.over_budget')).toMatchObject({
      level: 'fail',
      params: { budget: usd(0.000001), spent: usd(0), high: usd(output.data['high_usd'] as number) },
    });
    expect(output.data['confirmed']).toBe(false);
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });

  it('asks again when the budget changes', async () => {
    const lib = await library();
    await estimate(lib, '--budget', '100', '--confirm');
    expect((await estimate(lib, '--budget', '200')).output.data['confirmed']).toBe(false);
  });

  it('stays confirmed as units finish, so a resumed run does not ask again', async () => {
    const lib = await library();
    await estimate(lib, '--budget', '100', '--confirm');
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(lib.home, 'book');
    store.run("UPDATE unit SET state = 'DONE' WHERE seq = 0");
    store.close();
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
  });

  it('asks again when the model changes', async () => {
    const lib = await library();
    await estimate(lib, '--budget', '100', '--confirm');
    setWorkspace(lib.home, 'translator_model: claude-opus-5-5\npii: [Forged Buyer]\n');
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });

  // 來源語言決定 `<glossary>` 列哪些詞條，只有 `keep_source` 的詞條會讓單位的文字變（ADR-0106）。
  it('asks again when only the source language changes', async () => {
    const lib = await library();
    await estimate(lib, '--budget', '100', '--confirm');
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    const path = join(lib.home, 'books', 'book', 'book.yaml');
    writeFileSync(path, readFileSync(path, 'utf8').replace('source_lang: en', 'source_lang: ja'));
    expect(bookYaml(lib.home)['source_lang']).toBe('ja');
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });

  // 譯名與角色風格會改變送出的內容，卻不在靜態前綴裡（ADR-0104 第 41 項）。
  describe('with a rule pack of its own', () => {
    function setPackFile(home: string, file: string, text: string): void {
      const dir = join(home, 'systems', 'child');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, file), text);
    }

    async function withPack(): Promise<Library> {
      const lib = await library();
      setPackFile(lib.home, 'pack.yaml', 'schema: tome-pack/1\nid: child\nversion: 0.1.0\nlicense: UNLICENSED\nsource_langs: [en]\n');
      setPackFile(lib.home, 'glossary.yaml', 'terms:\n  - source: { en: warden }\n    target: 看守人\n');
      setPackFile(lib.home, 'roles.yaml', 'roles:\n  gm_note:\n    style: 語氣直接。\n');
      const path = join(lib.home, 'books', 'book', 'book.yaml');
      writeFileSync(path, `${readFileSync(path, 'utf8')}system: child\n`);
      await estimate(lib, '--budget', '100', '--confirm');
      expect((await estimate(lib)).output.data['confirmed']).toBe(true);
      return lib;
    }

    it('asks again when only the target of a term changes', async () => {
      const lib = await withPack();
      setPackFile(lib.home, 'glossary.yaml', 'terms:\n  - source: { en: warden }\n    target: 守衛\n');
      expect((await estimate(lib)).output.data['confirmed']).toBe(false);
    });

    it('asks again when only the style of a role changes', async () => {
      const lib = await withPack();
      setPackFile(lib.home, 'roles.yaml', 'roles:\n  gm_note:\n    style: 語氣溫和。\n');
      expect((await estimate(lib)).output.data['confirmed']).toBe(false);
    });

    it('stays confirmed when nothing in the pack changed', async () => {
      const lib = await withPack();
      expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    });
  });
});

describe('tome estimate --realtime (ADR-0104)', () => {
  it('prices the requests at the realtime rate', async () => {
    const lib = await library();
    const batch = (await estimate(lib)).output.data;
    const realtime = (await estimate(lib, '--realtime')).output.data;
    expect(batch['mode']).toBe('batch');
    expect(realtime['mode']).toBe('realtime');
    expect(realtime['high_usd']).toBeGreaterThan(batch['high_usd'] as number);
  });

  it('is not kept in book.yaml', async () => {
    const lib = await library();
    await estimate(lib, '--realtime', '--budget', '100');
    expect(Object.values(bookYaml(lib.home))).not.toContain('realtime');
    expect((await estimate(lib)).output.data['mode']).toBe('batch');
  });

  it('asks again when the mode changes', async () => {
    const lib = await library();
    await estimate(lib, '--realtime', '--budget', '100', '--confirm');
    expect((await estimate(lib, '--realtime')).output.data['confirmed']).toBe(true);
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });
});

describe('--chapters (ADR-0103)', () => {
  it('keeps the range in book.yaml and uses it from then on', async () => {
    const lib = await library();
    await estimate(lib, '--chapters', '1');
    expect(bookYaml(lib.home)['chapters']).toBe('1');
    expect((await estimate(lib)).output.data['units']).toBe(3);
  });

  it('counts only the units of the chosen chapters', async () => {
    const lib = await library();
    const path = join(lib.home, 'books', 'book', 'ir', 'document.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as { blocks: { id: string }[]; sections: unknown[] };
    document.sections = [
      { title: 'One', block_id: document.blocks[0]?.id, children: [] },
      { title: 'Two', block_id: document.blocks[2]?.id, children: [] },
    ];
    writeFileSync(path, JSON.stringify(document));
    expect((await estimate(lib)).output.data['units']).toBe(3);
    expect((await estimate(lib, '--chapters', '1')).output.data['units']).toBe(2);
    expect((await estimate(lib, '--chapters', '2')).output.data['units']).toBe(1);
    expect((await estimate(lib, '--chapters', '1-2')).output.data['units']).toBe(3);
  });

  it('asks again when the range changes', async () => {
    const lib = await library();
    await estimate(lib, '--budget', '100', '--confirm');
    const path = join(lib.home, 'books', 'book', 'ir', 'document.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as { blocks: { id: string }[]; sections: unknown[] };
    document.sections = [
      { title: 'One', block_id: document.blocks[0]?.id, children: [] },
      { title: 'Two', block_id: document.blocks[2]?.id, children: [] },
    ];
    writeFileSync(path, JSON.stringify(document));
    expect((await estimate(lib, '--chapters', '2')).output.data['confirmed']).toBe(false);
  });

  /** 第一章是前兩個單位，第二章是第三個。 */
  function twoChapters(home: string): void {
    const path = join(home, 'books', 'book', 'ir', 'document.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as { blocks: { id: string }[]; sections: unknown[] };
    document.sections = [
      { title: 'One', block_id: document.blocks[0]?.id, children: [] },
      { title: 'Two', block_id: document.blocks[2]?.id, children: [] },
    ];
    writeFileSync(path, JSON.stringify(document));
  }

  // 指紋只算範圍內要送 LLM 的單位：範圍外的文字改了，要送的請求不變（ADR-0054、ADR-0103）。
  it('stays confirmed when a chapter outside the range changes', async () => {
    const lib = await library();
    twoChapters(lib.home);
    expect((await estimate(lib, '--chapters', '1', '--budget', '100', '--confirm')).output.data['confirmed']).toBe(true);
    const path = join(lib.home, 'books', 'book', 'ir', 'document.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as { blocks: { text: string; raw?: string }[] };
    const last = document.blocks[2];
    if (last === undefined) throw new Error('the book is too short');
    last.text = `${last.text} The ferry waits.`;
    if (last.raw !== undefined) last.raw = last.text;
    writeFileSync(path, JSON.stringify(document));
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    // 範圍內的改了就要重新確認。
    const first = document.blocks[0];
    if (first === undefined) throw new Error('the book is too short');
    first.text = `${first.text} The ferry waits.`;
    if (first.raw !== undefined) first.raw = first.text;
    writeFileSync(path, JSON.stringify(document));
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });

  // 範圍照使用者寫的字進指紋：寫出範圍就要重新確認，即使涵蓋整本書。
  it('asks again when a range is named, even one that covers the whole book', async () => {
    const lib = await library();
    twoChapters(lib.home);
    await estimate(lib, '--budget', '100', '--confirm');
    expect((await estimate(lib, '--chapters', '1-2')).output.data).toMatchObject({ units: 3, confirmed: false });
  });

  it('refuses a range the book does not have, and keeps the old one', async () => {
    const lib = await library();
    await estimate(lib, '--chapters', '1');
    const { exit, output } = await estimate(lib, '--chapters', '9');
    expect(exit).toBe(2);
    expect(codes(output)).toEqual(['chapters.invalid']);
    expect(bookYaml(lib.home)['chapters']).toBe('1');
  });
});

describe('--chapter-level (ADR-0115)', () => {
  /** 一個書名底下兩章，跟公有領域那本的書籤一樣是兩層。 */
  function nested(home: string): void {
    const path = join(home, 'books', 'book', 'ir', 'document.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as { blocks: { id: string }[]; sections: unknown[] };
    document.sections = [
      {
        title: 'Book',
        block_id: document.blocks[0]?.id,
        children: [
          { title: 'One', block_id: document.blocks[1]?.id, children: [] },
          { title: 'Two', block_id: document.blocks[2]?.id, children: [] },
        ],
      },
    ];
    writeFileSync(path, JSON.stringify(document));
  }

  it('keeps the level in book.yaml, and numbers the chapters down to it', async () => {
    const lib = await library();
    nested(lib.home);
    expect((await estimate(lib, '--chapters', '1')).output.data['units']).toBe(3);
    const { exit, output } = await estimate(lib, '--chapter-level', '2', '--chapters', '2');
    expect(exit).toBe(0);
    expect(output.data).toMatchObject({ units: 1, chapter_level: 2 });
    expect(bookYaml(lib.home)).toMatchObject({ chapter_level: 2, chapters: '2' });
    expect((await estimate(lib, '--chapters', '1-3')).output.data['units']).toBe(3);
  });

  it('says how many bookmarks each level has, with numbers alone', async () => {
    const lib = await library();
    nested(lib.home);
    const { output, text } = await estimate(lib, '--chapter-level', '2');
    const levels = output.findings.find(({ code }) => code === 'chapters.levels');
    expect(levels?.params).toEqual({ book: 'book', levels: '2', counts: '1／2', level: '2', chapters: '3' });
    expect(text).not.toContain('One');
  });

  it('says nothing of levels for a book with one', async () => {
    const lib = await library();
    expect(codes((await estimate(lib)).output)).not.toContain('chapters.levels');
  });

  it.each([['3'], ['0'], ['2.5'], ['two']])('refuses level %s, and keeps book.yaml as it was', async (level) => {
    const lib = await library();
    nested(lib.home);
    const { exit, output } = await estimate(lib, '--chapter-level', level);
    expect(exit).toBe(2);
    expect(output.findings[0]).toMatchObject({ code: 'chapter_level.invalid', params: { value: level, levels: '2' } });
    expect(bookYaml(lib.home)['chapter_level']).toBeUndefined();
  });

  // 已存的範圍是依舊的層級編號，換層級就會指到別的章（ADR-0115）。
  it('asks for --chapters with a new level when a range is saved', async () => {
    const lib = await library();
    nested(lib.home);
    await estimate(lib, '--chapters', '1');
    const refused = await estimate(lib, '--chapter-level', '2');
    expect(refused.exit).toBe(2);
    expect(refused.output.findings[0]).toMatchObject({ code: 'chapter_level.needs_chapters', params: { chapters: '1' } });
    expect(bookYaml(lib.home)['chapter_level']).toBeUndefined();
    expect((await estimate(lib, '--chapter-level', '1')).exit).toBe(0);
    expect((await estimate(lib, '--chapter-level', '2', '--chapters', '3')).output.data['units']).toBe(1);
  });

  it('asks again for a confirmation when the level changes', async () => {
    const lib = await library();
    nested(lib.home);
    await estimate(lib, '--budget', '100', '--confirm');
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    expect((await estimate(lib, '--chapter-level', '2')).output.data['confirmed']).toBe(false);
  });

  it('asks again when one level gives way to another, with no range saved', async () => {
    const lib = await library();
    nested(lib.home);
    await estimate(lib, '--chapter-level', '1', '--budget', '100', '--confirm');
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    expect((await estimate(lib, '--chapter-level', '2')).output.data['confirmed']).toBe(false);
  });
});

describe('tome translate --dry-run (ADR-0103)', () => {
  async function dryRun(lib: Library): Promise<{ exit: number; output: Envelope }> {
    const { io, stdout } = lib.session();
    const exit = await run(['translate', 'book', '--dry-run', '--json'], io);
    return { exit, output: envelope(stdout()) };
  }

  it('builds every request, sends nothing, and says so', async () => {
    const lib = await library();
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const { exit, output } = await dryRun(lib);
    expect(exit).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    expect(output.data).toMatchObject({ book: 'book', requests: 1, units: 3, kept: 0, model: MODEL });
    expect(codes(output)).toContain('dry_run.done');
  });

  it('counts the units kept as they are, as the estimate does (ADR-0111)', async () => {
    const lib = await library();
    addSceneBreak(lib.home);
    const { output } = await dryRun(lib);
    expect(output.data).toMatchObject({ units: 3, kept: 1 });
    expect(output.findings.find((item) => item.code === 'dry_run.done')?.params).toMatchObject({ kept: '1' });
  });

  it('puts no book text in what it reports', async () => {
    const lib = await library();
    const { io, stdout } = lib.session();
    await run(['translate', 'book', '--dry-run'], io);
    expect(stdout()).toContain('未送出任何資料');
    expect(stdout()).not.toContain('warden');
  });

  it('agrees with the estimate', async () => {
    const lib = await library();
    const planned = (await dryRun(lib)).output.data;
    const estimated = (await estimate(lib)).output.data;
    expect(planned['high_usd']).toBe(estimated['high_usd']);
  });

  it('agrees with the estimate in realtime too', async () => {
    const lib = await library();
    const { io, stdout } = lib.session();
    await run(['translate', 'book', '--dry-run', '--realtime', '--json'], io);
    const planned = envelope(stdout()).data;
    expect(planned['mode']).toBe('realtime');
    expect(planned['high_usd']).toBe((await estimate(lib, '--realtime')).output.data['high_usd']);
  });

  it('checks the gate, and repeats neither the entry nor the text (ADR-0099 item 21)', async () => {
    const lib = await library({ config: `translator_model: ${MODEL}\npii: [warden]\n` });
    const { io, stdout } = lib.session();
    expect(await run(['translate', 'book', '--dry-run', '--json'], io)).toBe(1);
    const blocked = envelope(stdout()).findings.find((item) => item.code === 'translate.blocked');
    expect(blocked?.level).toBe('fail');
    expect(Number(blocked?.params['count'])).toBeGreaterThan(0);
    expect(stdout()).not.toContain('warden');
  });

  it('leaves the units alone when the gate finds something, as it sends nothing', async () => {
    const lib = await library({ config: `translator_model: ${MODEL}\npii: [warden]\n` });
    await dryRun(lib);
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(lib.home, 'book');
    const states = store.all<{ state: string }>("SELECT state FROM unit WHERE state <> 'PENDING'");
    store.close();
    expect(states).toEqual([]);
  });

  it('honors the exceptions of the book', async () => {
    const lib = await library({ config: `translator_model: ${MODEL}\npii: [warden]\n` });
    const path = join(lib.home, 'books', 'book', 'book.yaml');
    writeFileSync(path, `${readFileSync(path, 'utf8')}pii_exceptions: [warden]\n`);
    const { exit, output } = await dryRun(lib);
    expect(exit).toBe(0);
    expect(codes(output)).not.toContain('translate.blocked');
  });

  it('skips units that are done', async () => {
    const lib = await library();
    await dryRun(lib);
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(lib.home, 'book');
    store.run("UPDATE unit SET state = 'DONE'");
    store.close();
    const { output } = await dryRun(lib);
    expect(output.data).toMatchObject({ requests: 0, units: 0 });
    expect(codes(output)).toContain('dry_run.done');
    expect(codes((await estimate(lib)).output)).toContain('estimate.nothing');
  });

  it.each(['FAILED_QA', 'REFUSED', 'BLOCKED', 'IN_FLIGHT', 'RECEIVED'])(
    'does not plan to send a unit in %s, which waits for something else',
    async (state) => {
      const lib = await library();
      await dryRun(lib);
      const { openBookStore } = await import('../../src/core/store.ts');
      const store = openBookStore(lib.home, 'book');
      store.run('UPDATE unit SET state = ?', state);
      store.close();
      expect((await dryRun(lib)).output.data).toMatchObject({ requests: 0, units: 0 });
    },
  );

  it.each(['QUEUED', 'STALE'])('plans to send a unit in %s', async (state) => {
    const lib = await library();
    await dryRun(lib);
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(lib.home, 'book');
    store.run('UPDATE unit SET state = ?', state);
    store.close();
    expect((await dryRun(lib)).output.data).toMatchObject({ units: 3 });
  });

  it('needs a key without --dry-run, and with it needs none (ADR-0109 item 5)', async () => {
    const lib = await library();
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    // 開發者的機器可能設了金鑰，這裡要拿掉。
    const env = { ...lib.env, TOME_ANTHROPIC_API_KEY: undefined };
    const { io, stdout } = lib.session({ env });
    expect(await run(['translate', 'book'], io)).toBe(1);
    expect(stdout()).toContain('找不到 anthropic 的金鑰');
    expect(await run(['translate', 'book', '--dry-run'], lib.session({ env }).io)).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

// 模式與加進去的那段文字都是這裡編的（ADR-0124）。
describe('patterns in book.yaml (ADR-0124)', () => {
  const GATE = 'p0009-000001';
  const CODE = "patterns:\n  - id: tide-code\n    use: mask\n    kind: code\n    regex: 'TC-\\d{3}'\n";

  function bookPath(home: string): string {
    return join(home, 'books', 'book', 'book.yaml');
  }

  function addPatterns(home: string, text: string): void {
    writeFileSync(bookPath(home), `${readFileSync(bookPath(home), 'utf8')}${text}`);
  }

  function editBook(home: string, from: string, to: string): void {
    writeFileSync(bookPath(home), readFileSync(bookPath(home), 'utf8').replace(from, to));
  }

  async function gateLibrary(patterns?: string): Promise<Library> {
    const lib = await library();
    addBlock(lib.home, GATE, 'Open the gate with TC-104 and roll 2d6.');
    if (patterns !== undefined) addPatterns(lib.home, patterns);
    return lib;
  }

  async function fromStore<T>(home: string, sql: string, ...params: string[]): Promise<T | undefined> {
    const { openBookStore } = await import('../../src/core/store.ts');
    const store = openBookStore(home, 'book');
    try {
      return store.get<T>(sql, ...params);
    } finally {
      store.close();
    }
  }

  async function gateUnit(home: string): Promise<string | undefined> {
    return (await fromStore<{ masked: string }>(home, 'SELECT masked FROM unit WHERE block_id = ?', GATE))?.masked;
  }

  it('masks with a book pattern, and says how many there are', async () => {
    const lib = await gateLibrary(CODE);
    const { exit, output, text } = await estimate(lib);
    expect(exit).toBe(0);
    expect(await gateUnit(lib.home)).toBe(
      'Open the gate with <ph id="1" kind="code"/> and roll <ph id="2" kind="dice"/>.',
    );
    expect(output.data['book_patterns']).toBe(1);
    expect(output.findings.find((item) => item.code === 'book.patterns')).toMatchObject({
      level: 'info',
      params: { count: '1' },
    });
    expect(text).not.toContain('TC-');
    const { io, stdout } = lib.session();
    await run(['estimate', 'book'], io);
    expect(stdout()).toContain('使用 book.yaml 的 1 個額外模式。');
  });

  it('says nothing of book patterns when there are none, and counts 0', async () => {
    const lib = await gateLibrary();
    const { output } = await estimate(lib);
    expect(await gateUnit(lib.home)).toBe('Open the gate with TC-104 and roll <ph id="1" kind="dice"/>.');
    expect(output.data['book_patterns']).toBe(0);
    expect(codes(output)).not.toContain('book.patterns');
  });

  it('says nothing for an empty list', async () => {
    const lib = await gateLibrary('patterns: []\n');
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(0);
    expect(output.data['book_patterns']).toBe(0);
    expect(codes(output)).not.toContain('book.patterns');
  });

  it('switches a pack pattern off with a book pattern of the same id', async () => {
    const lib = await gateLibrary("patterns:\n  - id: dice\n    use: mask\n    regex: 'NO-MATCH-\\d{9}'\n");
    await estimate(lib);
    expect(await gateUnit(lib.home)).toBe('Open the gate with TC-104 and roll 2d6.');
  });

  it('lets a book pattern win a tie with a pack pattern', async () => {
    const lib = await gateLibrary("patterns:\n  - id: roll\n    use: mask\n    regex: '\\dd\\d'\n");
    await estimate(lib);
    expect(await gateUnit(lib.home)).toBe('Open the gate with TC-104 and roll <ph id="1" kind="roll"/>.');
  });

  it('stops at a pattern that does not compile, builds no unit, and keeps the regex out', async () => {
    const lib = await gateLibrary("patterns:\n  - id: broken\n    use: mask\n    regex: 'TC-(\\d'\n");
    const { exit, output, text } = await estimate(lib);
    expect(exit).toBe(1);
    expect(output.findings.find((item) => item.code === 'book.bad_pattern')).toMatchObject({
      level: 'fail',
      params: { pattern: 'broken', reason: 'invalid_regex' },
    });
    expect(codes(output)).not.toContain('estimate.done');
    expect(codes(output)).not.toContain('book.patterns');
    expect(text).not.toContain('TC-');
    expect((await fromStore<{ count: number }>(lib.home, 'SELECT COUNT(*) AS count FROM unit'))?.count).toBe(0);
    const { io, stdout } = lib.session();
    expect(await run(['estimate', 'book'], io)).toBe(1);
    expect(stdout()).toContain('book.yaml 的模式 broken 無法使用（invalid_regex）');
  });

  it('stops at an id written twice', async () => {
    const lib = await gateLibrary(`${CODE}  - id: tide-code\n    use: mask\n    regex: 'TD-\\d{3}'\n`);
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(1);
    expect(output.findings.find((item) => item.code === 'book.bad_pattern')?.params).toEqual({
      pattern: 'tide-code',
      reason: 'duplicate_id',
    });
  });

  it('warns about a risky pattern, and still estimates', async () => {
    const lib = await gateLibrary("patterns:\n  - id: nested\n    use: mask\n    regex: '(?:TC-\\d+)+'\n");
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(0);
    expect(output.findings.find((item) => item.code === 'pack.risky_regex')).toMatchObject({
      level: 'warn',
      params: { pattern: 'nested', risk: 'nested_quantifier' },
    });
    expect(codes(output)).toContain('estimate.done');
  });

  it('refuses a detect pattern, as book.yaml then does not fit tome-book/1', async () => {
    const lib = await gateLibrary("patterns:\n  - id: marker\n    use: detect\n    regex: '^GM'\n");
    const { exit, output } = await estimate(lib);
    expect(exit).toBe(2);
    expect(codes(output)).toEqual(['config.bad_schema']);
  });

  it('keeps the patterns when it writes the budget back to book.yaml', async () => {
    const lib = await gateLibrary(CODE);
    await estimate(lib, '--budget', '100');
    expect(bookYaml(lib.home)['patterns']).toEqual([{ id: 'tide-code', use: 'mask', kind: 'code', regex: 'TC-\\d{3}' }]);
  });

  it('asks again when a pattern changes what it masks, and not when it masks nothing more', async () => {
    const lib = await gateLibrary();
    await estimate(lib, '--budget', '100', '--confirm');
    addPatterns(lib.home, "patterns:\n  - id: unused\n    use: mask\n    regex: 'ZZ-\\d{9}'\n");
    expect((await estimate(lib)).output.data['confirmed']).toBe(true);
    editBook(lib.home, "'ZZ-\\d{9}'", "'TC-\\d{3}'");
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
  });

  it('asks again when only the kind of a pattern changes', async () => {
    const lib = await gateLibrary(CODE);
    await estimate(lib, '--budget', '100', '--confirm');
    editBook(lib.home, 'kind: code', 'kind: gate_code');
    expect((await estimate(lib)).output.data['confirmed']).toBe(false);
    expect(await gateUnit(lib.home)).toContain('kind="gate_code"');
  });

  it('counts the book patterns in a dry run too', async () => {
    const lib = await gateLibrary(CODE);
    const { io, stdout } = lib.session();
    expect(await run(['translate', 'book', '--dry-run', '--json'], io)).toBe(0);
    const output = envelope(stdout());
    expect(output.data['book_patterns']).toBe(1);
    expect(codes(output)).toContain('book.patterns');
  });
});
