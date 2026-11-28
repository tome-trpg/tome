import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 離線實測的對照組（brief 055、ADR-0144 第 8 項）：證明紀錄的方法抓得到 Xberg 自己的連線。
// 用空的模型快取、不設離線變數，直接叫 Xberg 解析一份 PDF；它會去 Hugging Face 下載版面模型，
// 在沒有網路的環境裡失敗。紀錄裡要看得到這次嘗試，不然方法有漏洞，實測不算數。
// 用法：node evals/xberg/control.ts <pdf>。結果不重要，結束碼一律 0。

const pdf = process.argv[2];
if (pdf === undefined) {
  process.stderr.write('usage: node evals/xberg/control.ts <pdf>\n');
  process.exit(2);
}
const empty = mkdtempSync(join(tmpdir(), 'xberg-control-'));
process.env['XBERG_CACHE_DIR'] = join(empty, 'xberg');
process.env['HF_HOME'] = join(empty, 'hf');
delete process.env['HF_HUB_OFFLINE'];
const require = createRequire(import.meta.url);
const xberg = require('@xberg-io/xberg') as {
  extractWithLayoutPages(input: object, config: object, pages: number[]): Promise<unknown>;
};
try {
  await xberg.extractWithLayoutPages(
    { kind: 'bytes', bytes: readFileSync(pdf), mimeType: 'application/pdf', filename: 'control.pdf' },
    { disableOcr: true, useCache: false, includeDocumentStructure: true, layout: { model: 'rt_detr', tableModel: 'tatr' } },
    [1],
  );
  process.stdout.write('control: extraction finished\n');
} catch {
  process.stdout.write('control: extraction failed, as expected without a network\n');
}
