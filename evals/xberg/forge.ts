import { mkdirSync } from 'node:fs';
import { forgeFile, type ForgeCase } from '../../tests/forge/index.ts';

// 把 tests/forge 的合成 PDF 寫到一個資料夾，給評估的 workflow 用（brief 055、ADR-0144）。
// 用法：node evals/xberg/forge.ts <資料夾> <案例…>，例如 blocks layout。

const [directory, ...cases] = process.argv.slice(2);
if (directory === undefined || cases.length === 0) {
  process.stderr.write('usage: node evals/xberg/forge.ts <dir> <case...>\n');
  process.exitCode = 2;
} else {
  mkdirSync(directory, { recursive: true });
  for (const name of cases) process.stdout.write(`${await forgeFile(name as ForgeCase, directory)}\n`);
}
