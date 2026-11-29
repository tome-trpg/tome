import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DocumentBlock, IrDocument } from '../../src/core/ir.ts';

// 回合 055 的比較工具（brief 055、ADR-0144 第 5、8 項）：同一份 PDF，兩個引擎組裝出來的 document 層
// 一致到什麼程度。基準是 Docling；Docling 不是正解，所以這裡的數字只報告，不設門檻。
// 只輸出數字與角色名稱，不輸出任何書本文字，維護者的書也能用。不連網。
// 用法：node evals/xberg/compare.ts <基準的 document.json> <比較的 document.json>。結束碼：0 正常、2 用法錯了。

export interface PageCounts {
  readonly ok: number;
  readonly failed: number;
  readonly skipped: number;
  /** 失敗頁的頁次（從 0 起算）與缺字數。 */
  readonly failed_pages: readonly { readonly page: number; readonly missing: number; readonly total: number }[];
  readonly missing: number;
  readonly total: number;
}

export function pageCounts(document: Pick<IrDocument, 'pages'>): PageCounts {
  const failed = document.pages.filter(({ status }) => status === 'failed');
  return {
    ok: document.pages.filter(({ status }) => status === 'ok').length,
    failed: failed.length,
    skipped: document.pages.filter(({ status }) => status === 'skipped').length,
    failed_pages: failed.map(({ page, missing, total }) => ({ page, missing: missing ?? 0, total: total ?? 0 })),
    missing: document.pages.reduce((sum, { missing }) => sum + (missing ?? 0), 0),
    total: document.pages.reduce((sum, { total }) => sum + (total ?? 0), 0),
  };
}

export interface Pair {
  readonly base: number;
  readonly other: number;
}

/** 用 `content_hash` 配對區塊：同樣的文字出現幾次就配幾對，依閱讀順序先到先配。 */
export function matchBlocks(base: readonly DocumentBlock[], other: readonly DocumentBlock[]): Pair[] {
  const waiting = new Map<string, number[]>();
  other.forEach(({ content_hash }, index) => {
    const list = waiting.get(content_hash) ?? [];
    list.push(index);
    waiting.set(content_hash, list);
  });
  const pairs: Pair[] = [];
  base.forEach(({ content_hash }, index) => {
    const next = waiting.get(content_hash)?.shift();
    if (next !== undefined) pairs.push({ base: index, other: next });
  });
  return pairs;
}

/** Kendall tau：1 是順序完全相同，-1 是完全相反。少於兩個點時沒有意義，回 null。 */
export function kendallTau(pairs: readonly Pair[]): number | null {
  if (pairs.length < 2) return null;
  let concordant = 0;
  let discordant = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    for (let j = i + 1; j < pairs.length; j += 1) {
      const a = pairs[i];
      const b = pairs[j];
      if (a === undefined || b === undefined) continue;
      const sign = Math.sign(a.base - b.base) * Math.sign(a.other - b.other);
      if (sign > 0) concordant += 1;
      else if (sign < 0) discordant += 1;
    }
  }
  const all = (pairs.length * (pairs.length - 1)) / 2;
  return (concordant - discordant) / all;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? null) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function pageOf(block: DocumentBlock): number {
  return block.spans[0]?.page ?? -1;
}

type Bbox = readonly [number, number, number, number];

export function iou(a: Bbox, b: Bbox): number {
  const width = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const height = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (width <= 0 || height <= 0) return 0;
  const overlap = width * height;
  const area = (box: Bbox) => (box[2] - box[0]) * (box[3] - box[1]);
  return overlap / (area(a) + area(b) - overlap);
}

/** 最少要幾個配對到的區塊，那一頁才算閱讀順序。 */
const ORDER_MIN = 3;
/** 表格框重疊多少才算同一張表。 */
const TABLE_IOU = 0.5;

export interface Comparison {
  readonly pages: { readonly base: PageCounts; readonly other: PageCounts };
  readonly blocks: {
    readonly base: number;
    readonly other: number;
    readonly matched: number;
    /** 基準的區塊有多少在另一邊找得到一模一樣的文字。 */
    readonly base_matched_share: number;
    readonly other_matched_share: number;
  };
  readonly roles: {
    /** 配對到的區塊裡，角色相同的比例。 */
    readonly agreement: number;
    readonly flow_agreement: number;
    /** `基準 → 比較` 的次數。 */
    readonly confusion: Readonly<Record<string, number>>;
    readonly base_counts: Readonly<Record<string, number>>;
    readonly other_counts: Readonly<Record<string, number>>;
  };
  readonly order: {
    /** 兩邊都 ok、配對到的區塊至少 ORDER_MIN 個的頁。 */
    readonly pages: number;
    readonly median_tau: number | null;
    readonly identical_share: number | null;
  };
  readonly tables: {
    readonly base: number;
    readonly other: number;
    /** 同一頁、框重疊 TABLE_IOU 以上的表。 */
    readonly matched: number;
    readonly same_shape: number;
    /** 形狀相同的表裡，同一格文字相同的比例。 */
    readonly cell_agreement: number | null;
  };
}

function counts(values: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const value of values) out[value] = (out[value] ?? 0) + 1;
  return out;
}

function share(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

function compareTables(base: IrDocument, other: IrDocument): Comparison['tables'] {
  const baseTables = base.blocks.filter(({ table }) => table !== undefined);
  const otherTables = other.blocks.filter(({ table }) => table !== undefined);
  const used = new Set<number>();
  let matched = 0;
  let sameShape = 0;
  let cells = 0;
  let agreeing = 0;
  for (const table of baseTables) {
    const span = table.spans[0];
    if (span === undefined) continue;
    let best = -1;
    let bestIou = TABLE_IOU;
    otherTables.forEach((candidate, index) => {
      const other = candidate.spans[0];
      if (used.has(index) || other === undefined || other.page !== span.page) return;
      const overlap = iou(span.bbox, other.bbox);
      if (overlap >= bestIou) {
        best = index;
        bestIou = overlap;
      }
    });
    const found = otherTables[best];
    if (found?.table === undefined || table.table === undefined) continue;
    used.add(best);
    matched += 1;
    if (found.table.rows !== table.table.rows || found.table.cols !== table.table.cols) continue;
    sameShape += 1;
    const texts = new Map(found.table.cells.map(({ row, col, text }) => [`${String(row)},${String(col)}`, text.trim()]));
    for (const { row, col, text } of table.table.cells) {
      cells += 1;
      if (texts.get(`${String(row)},${String(col)}`) === text.trim()) agreeing += 1;
    }
  }
  return {
    base: baseTables.length,
    other: otherTables.length,
    matched,
    same_shape: sameShape,
    cell_agreement: cells === 0 ? null : agreeing / cells,
  };
}

export function compareDocuments(base: IrDocument, other: IrDocument): Comparison {
  const pairs = matchBlocks(base.blocks, other.blocks);
  const confusion: Record<string, number> = {};
  let sameRole = 0;
  let sameFlow = 0;
  for (const { base: b, other: o } of pairs) {
    const left = base.blocks[b];
    const right = other.blocks[o];
    if (left === undefined || right === undefined) continue;
    if (left.role === right.role) sameRole += 1;
    if (left.flow === right.flow) sameFlow += 1;
    const key = `${left.role} -> ${right.role}`;
    confusion[key] = (confusion[key] ?? 0) + 1;
  }
  const okBoth = new Set(
    base.pages
      .filter(({ status }) => status === 'ok')
      .map(({ page }) => page)
      .filter((page) => other.pages.some((entry) => entry.page === page && entry.status === 'ok')),
  );
  const byPage = new Map<number, Pair[]>();
  for (const pair of pairs) {
    const left = base.blocks[pair.base];
    const right = other.blocks[pair.other];
    if (left === undefined || right === undefined) continue;
    const page = pageOf(left);
    if (page !== pageOf(right) || !okBoth.has(page)) continue;
    const list = byPage.get(page) ?? [];
    list.push(pair);
    byPage.set(page, list);
  }
  const taus = [...byPage.values()]
    .filter((list) => list.length >= ORDER_MIN)
    .map((list) => kendallTau(list))
    .filter((tau): tau is number => tau !== null);
  return {
    pages: { base: pageCounts(base), other: pageCounts(other) },
    blocks: {
      base: base.blocks.length,
      other: other.blocks.length,
      matched: pairs.length,
      base_matched_share: share(pairs.length, base.blocks.length),
      other_matched_share: share(pairs.length, other.blocks.length),
    },
    roles: {
      agreement: share(sameRole, pairs.length),
      flow_agreement: share(sameFlow, pairs.length),
      confusion,
      base_counts: counts(base.blocks.map(({ role }) => role)),
      other_counts: counts(other.blocks.map(({ role }) => role)),
    },
    order: {
      pages: taus.length,
      median_tau: median(taus),
      identical_share: taus.length === 0 ? null : share(taus.filter((tau) => tau === 1).length, taus.length),
    },
    tables: compareTables(base, other),
  };
}

function main(args: readonly string[]): number {
  if (args.length !== 2) {
    process.stderr.write('usage: node evals/xberg/compare.ts <base document.json> <other document.json>\n');
    return 2;
  }
  try {
    const [base, other] = args.map((path) => JSON.parse(readFileSync(path, 'utf8')) as IrDocument);
    if (base?.layer !== 'document' || other?.layer !== 'document') throw new Error('both files must be document layers');
    process.stdout.write(`${JSON.stringify(compareDocuments(base, other), null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    return 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
