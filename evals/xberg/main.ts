import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 回合 055 評估用的 Xberg 轉接器（brief 055、ADR-0144）：一邊是 tome-engine/1，一邊是 Xberg 的 Node 綁定。
// 不是 TOME 的正式引擎，不隨套件發佈。輸出每頁一個 tome-ir/1 的 source 頁，後面由 TOME 自己組裝。
// 主程式與這裡只靠 tome-ir 的 JSON Schema 溝通（白皮書 §5.3）。
//
// 執行時 MUST 離線（ADR-0039）：權重只在 --prepare 下載，執行前先驗 SHA-256，缺了就失敗，
// 不讓 Xberg 自己去下載，也不靜默改用沒有版面模型的解析。

export const ENGINE = 'xberg';
const LICENSE = { code: 'MIT', weights: 'Apache-2.0 AND MIT' };

/**
 * 版面模型。預設 RT-DETR；評估在 runner 的公開素材上另跑一組 PP-DocLayoutV3（ADR-0144 第 6 項），
 * 用環境變數 `TOME_XBERG_LAYOUT=pp_doc_layout_v_3` 切換。Node 綁定的型別定義只列 `rt_detr`，
 * 執行期的列舉另有 `pp_doc_layout_v_3`。
 */
export type LayoutModel = 'rt_detr' | 'pp_doc_layout_v_3';

export function layoutModel(env: NodeJS.ProcessEnv = process.env): LayoutModel {
  return env['TOME_XBERG_LAYOUT'] === 'pp_doc_layout_v_3' ? 'pp_doc_layout_v_3' : 'rt_detr';
}

/** Xberg 1.5.4 的 `layout/model_manager.rs` 釘的模型。路徑是 Xberg 先找的 `$XBERG_CACHE_DIR/layout/<類型>/<檔名>`。 */
export const MODELS = [
  {
    type: 'rtdetr',
    use: 'rt_detr',
    file: 'model.onnx',
    url: 'https://huggingface.co/xberg-io/layout-models/resolve/c6bf493e2f7b0b9a29a5870da9880c14e20ff0a3/rtdetr/model.onnx',
    sha256: '3bf2fb0ee6df87435b7ae47f0f3930ec3dc97ec56fd824acc6d57bc7a6b89ef2',
    size: 169_089_059,
  },
  {
    type: 'pp_doclayout_v3',
    use: 'pp_doc_layout_v_3',
    file: 'pp_doclayout_v3.onnx',
    url: 'https://huggingface.co/xberg-io/layout-models/resolve/a0c2d342e16a2d892782f9ea2fb54619b76a9186/pp_doclayout_v3/model.onnx',
    sha256: '45bf71750b00739a41fc209f132eb104a4d6b5bb29483c9078164d8b87cf28ba',
    size: 130_502_049,
  },
  {
    type: 'tatr',
    use: 'all',
    file: 'tatr.onnx',
    url: 'https://huggingface.co/xberg-io/layout-models/resolve/c6bf493e2f7b0b9a29a5870da9880c14e20ff0a3/tatr/model.onnx',
    sha256: 'c11f4033da75e9c4d41c403ef356e89caa0a37a7d111b55461e7d5ba856bb6b6',
    size: 30_158_413,
  },
] as const;

export function modelsFor(layout: LayoutModel): readonly (typeof MODELS)[number][] {
  return MODELS.filter(({ use }) => use === 'all' || use === layout);
}

/** Xberg 文件結構的節點類型對到核心角色。沒列到的有字就當段落，內容不能不見。遊戲概念不在這裡（ADR-0023）。 */
const ROLES: Readonly<Record<string, string>> = {
  title: 'title',
  heading: 'heading',
  paragraph: 'paragraph',
  list_item: 'list_item',
  table: 'table',
  image: 'figure',
  footnote: 'footnote',
};

/** 頁首、頁尾是 `furniture`；註腳層照它的節點類型。 */
const FURNITURE_LAYERS = new Set(['header', 'footer']);

export interface Manifest {
  readonly schema: string;
  readonly pdf: string;
  readonly pdf_sha256: string;
  readonly pages: readonly number[];
  readonly output_dir: string;
  readonly data_dir: string;
  readonly source_lang: string;
  readonly config_hash: string;
  readonly options: { readonly device: string };
}

interface Box {
  readonly x0?: number;
  readonly y0?: number;
  readonly x1?: number;
  readonly y1?: number;
}

interface GridCell {
  readonly content: string;
  readonly row: number;
  readonly col: number;
  readonly rowSpan: number;
  readonly colSpan: number;
  readonly isHeader: boolean;
}

export interface XbergNode {
  readonly content: {
    readonly node_type: string;
    readonly text?: string;
    readonly description?: string;
    readonly grid?: { readonly rows?: number; readonly cols?: number; readonly cells?: readonly GridCell[] };
  };
  readonly contentLayer?: string;
  readonly parent?: number;
  readonly page?: number;
  readonly pageEnd?: number;
  readonly bbox?: Box;
}

function hasBox(box: Box | undefined): box is Required<Box> {
  return box?.x0 !== undefined && box.y0 !== undefined && box.x1 !== undefined && box.y1 !== undefined;
}

/** 節點自己沒有框時往上找：Xberg 的標題常常只有外層的群組帶框。 */
function boxOf(nodes: readonly XbergNode[], node: XbergNode): Required<Box> | undefined {
  let current: XbergNode | undefined = node;
  for (let depth = 0; current !== undefined && depth < 8; depth += 1) {
    if (hasBox(current.bbox)) return current.bbox;
    current = current.parent === undefined ? undefined : nodes[current.parent];
  }
  return undefined;
}

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

interface Cell {
  row: number;
  col: number;
  text: string;
  row_span?: number;
  col_span?: number;
  header?: boolean;
}

export interface Block {
  id: string;
  content_hash: string;
  role: string;
  spans: { page: number; bbox: [number, number, number, number] }[];
  text: string;
  raw: string;
  lang: string;
  writing_mode: 'horizontal-tb';
  provenance: { engine: string; version: string; config_hash: string };
  table?: { rows: number; cols: number; cells: Cell[] };
}

export interface PageBlocks {
  readonly blocks: Map<number, Block[]>;
  /** 跨頁的節點：放在起始頁，另外數，評估時報告。 */
  readonly crossPage: number;
  /** 自己與上層都沒有框、用前後節點估的。 */
  readonly estimated: number;
  /** 連估都沒辦法、只好用整頁的節點。 */
  readonly boxless: number;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function tableOf(grid: NonNullable<XbergNode['content']['grid']>): NonNullable<Block['table']> {
  const cells = (grid.cells ?? []).map((cell) => {
    const entry: Cell = { row: cell.row, col: cell.col, text: cell.content };
    if (cell.rowSpan > 1) entry.row_span = cell.rowSpan;
    if (cell.colSpan > 1) entry.col_span = cell.colSpan;
    if (cell.isHeader) entry.header = true;
    return entry;
  });
  const rows = Math.max(grid.rows ?? 0, ...cells.map(({ row, row_span }) => row + (row_span ?? 1)), 1);
  const cols = Math.max(grid.cols ?? 0, ...cells.map(({ col, col_span }) => col + (col_span ?? 1)), 1);
  return { rows, cols, cells };
}

/** 估計的標題高度，PDF 點。 */
const LINE = 14;

/**
 * Xberg 1.5.4 的標題節點常常沒有框（文件結構、逐元素輸出與 hierarchy 都沒有）。整頁大的框會打亂組裝的
 * 閱讀順序與邊欄判斷，所以用 Xberg 給的前後節點估：放在下一個節點的正上方，寬度跟它一樣，
 * 上緣不超過前一個節點的下緣。這是轉接器的補救，ADR-0144 記下估了幾個。
 */
export function estimateBox(previous: Required<Box> | undefined, next: Required<Box> | undefined): Required<Box> | undefined {
  if (next !== undefined) {
    const room = previous !== undefined && previous.y0 > next.y1 ? Math.min(previous.y0, next.y1 + 3 * LINE) : next.y1 + LINE;
    return { x0: next.x0, y0: next.y1, x1: next.x1, y1: room };
  }
  if (previous !== undefined) return { x0: previous.x0, y0: previous.y0 - LINE, x1: previous.x1, y1: previous.y0 };
  return undefined;
}

interface Entry {
  readonly node: XbergNode;
  readonly page: number;
  readonly text: string;
  readonly table: Block['table'];
  box: Required<Box> | undefined;
}

/**
 * 把 Xberg 文件結構的節點分到各頁。頁碼從 0 起算；座標是 PDF 點、原點在左下，跟 `src/core/pdf.ts` 一樣。
 * 容器（群組、清單、引言）與換頁沒有自己的字，略過。沒有框的節點先往上找，再用前後節點估，都不行才用整頁。
 */
export function blocksFromNodes(
  nodes: readonly XbergNode[],
  sizes: ReadonlyMap<number, PageSize>,
  manifest: Pick<Manifest, 'source_lang' | 'config_hash' | 'pages'>,
  version: string,
): PageBlocks {
  const wanted = new Set(manifest.pages);
  const blocks = new Map<number, Block[]>(manifest.pages.map((page) => [page, []]));
  const seen = new Map<string, number>();
  let crossPage = 0;
  const entries: Entry[] = [];
  for (const node of nodes) {
    if (node.page === undefined) continue;
    const page = node.page - 1;
    if (!wanted.has(page)) continue;
    const { node_type: type } = node.content;
    const table = type === 'table' && node.content.grid !== undefined ? tableOf(node.content.grid) : undefined;
    const text = table
      ? table.cells.map((cell) => cell.text).join('\n')
      : (node.content.text ?? (type === 'image' ? (node.content.description ?? '') : ''));
    if (text === '' && table === undefined) continue;
    if (node.pageEnd !== undefined && node.pageEnd !== node.page) crossPage += 1;
    entries.push({ node, page, text, table, box: boxOf(nodes, node) });
  }
  const neighbour = (from: number, step: number, page: number) => {
    for (let index = from + step; index >= 0 && index < entries.length; index += step) {
      const entry = entries[index];
      if (entry?.page !== page) return undefined;
      if (entry.box !== undefined) return entry.box;
    }
    return undefined;
  };
  let estimated = 0;
  let boxless = 0;
  const guesses = entries.map((entry, index) =>
    entry.box === undefined ? estimateBox(neighbour(index, -1, entry.page), neighbour(index, 1, entry.page)) : undefined,
  );
  entries.forEach((entry, index) => {
    if (entry.box !== undefined) return;
    entry.box = guesses[index];
    if (entry.box === undefined) boxless += 1;
    else estimated += 1;
  });
  for (const { node, page, text, table, box } of entries) {
    const { node_type: type } = node.content;
    const size = sizes.get(page) ?? { width: 612, height: 792 };
    const bbox: [number, number, number, number] =
      box === undefined ? [0, 0, size.width, size.height] : [box.x0, box.y0, box.x1, box.y1];
    const digest = sha256(text);
    const base = `p${String(page).padStart(4, '0')}-${digest.slice(0, 6)}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const furniture = node.contentLayer !== undefined && FURNITURE_LAYERS.has(node.contentLayer);
    const block: Block = {
      id: count === 0 ? base : `${base}-${String(count)}`,
      content_hash: digest,
      role: furniture ? 'furniture' : (ROLES[type] ?? 'paragraph'),
      spans: [{ page, bbox }],
      text,
      raw: text,
      lang: manifest.source_lang,
      writing_mode: 'horizontal-tb',
      provenance: { engine: ENGINE, version, config_hash: manifest.config_hash },
    };
    if (table) block.table = table;
    blocks.get(page)?.push(block);
  }
  return { blocks, crossPage, estimated, boxless };
}

/** 先寫暫存檔再換名字，當掉時不會留下半個檔案。 */
function writeJson(path: string, value: unknown): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify(value));
  renameSync(temporary, path);
}

function fileSha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

export function modelPath(data: string, model: (typeof MODELS)[number]): string {
  return join(data, 'xberg', 'layout', model.type, model.file);
}

/**
 * 模型都在、大小與 SHA-256 都對才算。回傳缺的或不對的模型類型。
 * 一定要先驗：模型不在、又設了 `HF_HUB_OFFLINE` 時，Xberg 1.5.4 會跳過版面模型照樣跑完，不報錯
 * （2026-11-29 在筆電上用空的快取試過）。
 */
export async function missingModels(data: string, layout: LayoutModel = layoutModel()): Promise<string[]> {
  const missing: string[] = [];
  for (const model of modelsFor(layout)) {
    const path = modelPath(data, model);
    try {
      if (statSync(path).size !== model.size || (await fileSha256(path)) !== model.sha256) missing.push(model.type);
    } catch {
      missing.push(model.type);
    }
  }
  return missing;
}

/** 安裝時下載權重，這是唯一連網的時候（tome-engine/1 的 prepare）。下載後驗大小與 SHA-256。 */
async function prepare(data: string): Promise<void> {
  const layout = layoutModel();
  for (const model of modelsFor(layout)) {
    const path = modelPath(data, model);
    if ((await missingModels(data, layout)).includes(model.type) === false) continue;
    mkdirSync(dirname(path), { recursive: true });
    const response = await fetch(model.url);
    if (!response.ok) throw new Error(`download of ${model.type} failed: ${String(response.status)}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== model.size || digest !== model.sha256) {
      throw new Error(`${model.type} does not match the pinned size and SHA-256`);
    }
    writeFileSync(`${path}.tmp`, bytes);
    renameSync(`${path}.tmp`, path);
  }
}

const here = dirname(fileURLToPath(import.meta.url));

/** 套件的 `exports` 沒有開放 `package.json`，直接讀安裝的那一份。 */
function xbergVersion(): string {
  const path = join(here, 'node_modules', '@xberg-io', 'xberg', 'package.json');
  return (JSON.parse(readFileSync(path, 'utf8')) as { version: string }).version;
}

/**
 * Xberg 的設定：只解析 PDF，關掉 OCR 與快取，每頁都跑版面模型與表格模型（TATR）。
 * 頁首、頁尾、註腳、浮水印與每頁重複的文字都要留著：Xberg 預設會拿掉它們，但字元守恆看的是整頁（S-14），
 * 頁首頁尾由 Xberg 的內容層標成 `furniture`，組裝時照樣認得出來。
 */
export function xbergConfig(layout: LayoutModel = layoutModel()) {
  return {
    disableOcr: true,
    useCache: false,
    includeDocumentStructure: true,
    outputFormat: 'markdown',
    layout: { model: layout, tableModel: 'tatr' },
    contentFilter: {
      includeHeaders: true,
      includeFooters: true,
      includeFootnotes: true,
      includeWatermarks: true,
      stripRepeatingText: false,
    },
    pdfOptions: { extractTables: true, extractImages: false, extractAnnotations: false, extractFormFields: false },
  } as const;
}

interface XbergResult {
  readonly results?: readonly {
    readonly document?: { readonly nodes?: readonly XbergNode[] };
    readonly metadata?: {
      readonly pages?: { readonly pages?: readonly { readonly number: number; readonly dimensions?: PageSize }[] };
    };
  }[];
  readonly errors?: readonly unknown[];
}

async function run(manifest: Manifest, say: (event: object) => void): Promise<number> {
  const missing = await missingModels(manifest.data_dir);
  if (missing.length > 0) {
    process.stderr.write(`layout models missing or changed: ${missing.join(', ')}; run tome engine add again\n`);
    return 2;
  }
  // Xberg 先找這裡的模型；Hugging Face 的快取指到一個空資料夾，執行時不碰使用者原有的快取。
  process.env['XBERG_CACHE_DIR'] = join(manifest.data_dir, 'xberg');
  process.env['HF_HOME'] = join(manifest.data_dir, 'hf');
  const require = createRequire(import.meta.url);
  const xberg = require('@xberg-io/xberg') as {
    extractWithLayoutPages(input: object, config: object, pages: number[]): Promise<XbergResult>;
  };
  const version = xbergVersion();
  let outcome: PageBlocks | undefined;
  try {
    const result = await xberg.extractWithLayoutPages(
      { kind: 'bytes', bytes: readFileSync(manifest.pdf), mimeType: 'application/pdf', filename: 'book.pdf' },
      xbergConfig(),
      manifest.pages.map((page) => page + 1),
    );
    const document = result.results?.[0];
    if (document !== undefined && (result.errors ?? []).length === 0) {
      const sizes = new Map(
        (document.metadata?.pages?.pages ?? []).flatMap(({ number, dimensions }) =>
          dimensions === undefined ? [] : [[number - 1, dimensions] as const],
        ),
      );
      outcome = blocksFromNodes(document.document?.nodes ?? [], sizes, manifest, version);
    }
  } catch {
    // 例外的訊息可能帶書本文字，不往外傳（ADR-0059）。
    outcome = undefined;
  }
  const results = manifest.pages.map((page) => {
    const blocks = outcome?.blocks.get(page);
    if (blocks === undefined) return { page, status: 'failed', reason: 'conversion_failed' };
    writeJson(join(manifest.output_dir, `p${String(page).padStart(4, '0')}.json`), {
      schema: 'tome-ir/1',
      layer: 'source',
      pdf_sha256: manifest.pdf_sha256,
      page,
      blocks,
    });
    return { page, status: 'ok' };
  });
  for (const result of results) say({ event: 'page', ...result });
  if (outcome !== undefined) {
    const { crossPage, estimated, boxless } = outcome;
    process.stderr.write(
      `cross-page nodes: ${String(crossPage)}, estimated boxes: ${String(estimated)}, whole-page boxes: ${String(boxless)}\n`,
    );
  }
  writeJson(join(manifest.output_dir, 'engine.json'), {
    schema: 'tome-engine/1',
    name: ENGINE,
    version,
    license: LICENSE,
    config_hash: manifest.config_hash,
    pages: results,
  });
  say({ event: 'done' });
  return 0;
}

async function main(args: readonly string[]): Promise<number> {
  const option = (name: string) => {
    const index = args.indexOf(name);
    return index < 0 ? undefined : args[index + 1];
  };
  if (args.includes('--version')) {
    process.stdout.write(`${xbergVersion()}\n`);
    return 0;
  }
  const data = option('--data');
  if (args.includes('--prepare') && data !== undefined) {
    await prepare(data);
    rmSync(join(data, 'hf'), { recursive: true, force: true });
    return 0;
  }
  const manifestPath = option('--manifest');
  if (manifestPath === undefined) {
    process.stderr.write('usage: node main.ts --version | --prepare --data <dir> | --manifest <path>\n');
    return 2;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
  // stdout 是事件，其他東西不能混進來。
  const say = (event: object) => process.stdout.write(`${JSON.stringify(event)}\n`);
  return run(manifest, say);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
