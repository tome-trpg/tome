import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAllowedLicense } from '../../tools/check-licenses.ts';

// 回合 055 的授權審查（brief 055、ADR-0144）：Xberg 的 Node 版在一個平台上實際帶了哪些 Rust crate 與
// 隨附元件，照 LC-1 嚴格判（ADR-0016、ADR-0043）。判法跟 tools/check-licenses.ts 相同：OR 取其一、
// AND 全部都要、看不懂的算不通過。TOME 自己綁套件的窄例外不適用。
//
// 連進二進位檔的 crate 用主程式的白名單。只在建置時用到的（build script 的相依、proc-macro）不進二進位檔，
// 比照開發相依，多收 DEV_ONLY_ALLOWED 的三種。
//
// 輸入都在 runner 上產生：`cargo tree` 的輸出、解開的 npm 平台套件、Xberg 原始碼裡的字型檔、
// npm registry 的 provenance。只輸出 JSON，不連網。結束碼：0 判完（結果在 JSON 的 verdict）、2 用法或輸入錯了。

/** tools/check-licenses.ts 的 ALLOWED 加 DEV_ONLY_ALLOWED。那邊沒有匯出，測試會比對兩邊一致。 */
export const BUILD_ONLY_ALLOWED: ReadonlySet<string> = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MPL-2.0',
  '0BSD',
  'BlueOak-1.0.0',
  'CC-BY-4.0',
]);

export interface Crate {
  readonly name: string;
  readonly version: string;
  /** Cargo.toml 的 `license`；只寫 `license-file` 的 crate 沒有這個欄位。 */
  readonly license?: string;
}

export type Scope = 'linked' | 'build' | 'bundled';

export interface Finding {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly scope: Scope;
}

/** 讀 `cargo tree --prefix none --format "{p}|{l}"` 的輸出，同一個 crate 只留一筆。 */
export function parseCargoTree(text: string): Crate[] {
  const seen = new Map<string, Crate>();
  for (const raw of text.split(/\r?\n/)) {
    // 重複出現的子樹，cargo tree 在行尾加「(*)」。
    const line = raw.trim().replace(/\s*\(\*\)$/, '');
    if (line === '') continue;
    const bar = line.lastIndexOf('|');
    const match = bar < 0 ? null : /^(\S+) v(\S+)/.exec(line.slice(0, bar));
    if (match === null) throw new SyntaxError(`unexpected cargo tree line: ${line}`);
    const [, name = '', version = ''] = match;
    const license = line.slice(bar + 1).trim();
    const key = `${name}@${version}`;
    if (!seen.has(key)) seen.set(key, license === '' ? { name, version } : { name, version, license });
  }
  return [...seen.values()];
}

/** Cargo 舊式的 `MIT/Apache-2.0` 是 OR。其他照原樣交給 SPDX 的解析。 */
export function normalizeCargoLicense(expression: string): string {
  return expression
    .split('/')
    .map((part) => part.trim())
    .join(' OR ');
}

function passes(license: string | undefined, allowed?: ReadonlySet<string>): boolean {
  if (license === undefined) return false;
  const expression = normalizeCargoLicense(license);
  return allowed === undefined ? isAllowedLicense(expression) : isAllowedLicense(expression, allowed);
}

export interface CrateJudgement {
  readonly linked: number;
  readonly build: number;
  readonly violations: readonly Finding[];
}

/**
 * `linked` 是 `-e normal,no-proc-macro` 的結果，也就是連進二進位檔的 crate；`all` 是 `-e normal,build`。
 * 只在 `all` 裡的算建置時用的。
 */
export function judgeCrates(linked: readonly Crate[], all: readonly Crate[]): CrateJudgement {
  const linkedKeys = new Set(linked.map(({ name, version }) => `${name}@${version}`));
  const buildOnly = all.filter(({ name, version }) => !linkedKeys.has(`${name}@${version}`));
  const violations: Finding[] = [];
  for (const crate of linked) {
    if (!passes(crate.license)) violations.push(finding(crate, 'linked'));
  }
  for (const crate of buildOnly) {
    if (!passes(crate.license, BUILD_ONLY_ALLOWED)) violations.push(finding(crate, 'build'));
  }
  return { linked: linked.length, build: buildOnly.length, violations };
}

function finding({ name, version, license }: Crate, scope: Scope): Finding {
  return { name, version, license: license ?? '(none)', scope };
}

export interface Component {
  readonly name: string;
  readonly license: string;
  /** 為什麼算它在這個平台上：哪個 crate、哪個檔案，或二進位檔裡找到的字型。 */
  readonly evidence: string;
}

// 不是 Rust crate、cargo 看不到的元件。授權照 Xberg 1.5.4 的 THIRD_PARTY_LICENSES.md。
// 由 crate 帶進來的：C／C++ 函式庫靜態連結進 .node，或執行時才載入。
const BY_CRATE: Readonly<Record<string, readonly Omit<Component, 'evidence'>[]>> = {
  'ort-sys': [{ name: 'ONNX Runtime', license: 'MIT' }],
  'xberg-tesseract': [
    { name: 'Tesseract', license: 'Apache-2.0' },
    { name: 'Leptonica', license: 'BSD-2-Clause' },
    { name: 'tessdata_fast eng.traineddata', license: 'Apache-2.0' },
  ],
  'xberg-libwpd': [
    { name: 'libwpd', license: 'MPL-2.0' },
    { name: 'librevenge', license: 'MPL-2.0' },
    { name: 'boost (header-only subset)', license: 'BSL-1.0' },
  ],
  'xberg-pdfium-render': [{ name: 'PDFium (loaded at run time)', license: 'BSD-3-Clause' }],
  'pdfium-render': [{ name: 'PDFium (loaded at run time)', license: 'BSD-3-Clause' }],
};

// npm 平台套件裡另外附的檔。
const BY_FILE: readonly { readonly pattern: RegExp; readonly name: string; readonly license: string }[] = [
  { pattern: /(^|\/)(lib)?onnxruntime[^/]*$/i, name: 'ONNX Runtime', license: 'MIT' },
  { pattern: /(^|\/)(lib)?heif[^/]*\.(so[^/]*|dll|dylib)$/i, name: 'libheif', license: 'LGPL-3.0-or-later' },
  { pattern: /(^|\/)(lib)?de265[^/]*\.(so[^/]*|dll|dylib)$/i, name: 'libde265', license: 'LGPL-3.0-or-later' },
  { pattern: /(^|\/)(lib)?aom[^/]*\.(so[^/]*|dll|dylib)$/i, name: 'libaom', license: 'BSD-2-Clause' },
  { pattern: /(^|\/)(lib)?x265[^/]*\.(so[^/]*|dll|dylib)$/i, name: 'x265', license: 'GPL-2.0-or-later' },
  { pattern: /(^|\/)z\.dll$/i, name: 'zlib', license: 'Zlib' },
];

/** xberg-native-pdf 用 `include_bytes!` 內嵌的字型檔，在 Xberg 原始碼的 `crates/xberg-native-pdf/src/fonts/assets/`。 */
export const FONT_ASSETS: readonly { readonly file: string; readonly name: string; readonly license: string }[] = [
  { file: 'DejaVuSans.ttf', name: 'DejaVu Sans', license: 'Bitstream-Vera' },
  { file: 'DejaVuSans-Bold.ttf', name: 'DejaVu Sans Bold', license: 'Bitstream-Vera' },
  { file: 'NotoEmoji-Regular.ttf', name: 'Noto Emoji', license: 'OFL-1.1' },
  { file: 'DroidSansFallbackFull.ttf', name: 'Droid Sans Fallback', license: 'Apache-2.0' },
];

/** 比對的長度。`include_bytes!` 原樣放進二進位檔，開頭 64 KiB 對得上就算有內嵌。 */
const FONT_PROBE_BYTES = 64 * 1024;

/** 找出字型檔有沒有原樣出現在二進位檔裡。字型檔不存在就略過，並記下來。 */
export function embeddedFonts(binary: Buffer, assets: string): { found: Component[]; missing: string[] } {
  const found: Component[] = [];
  const missing: string[] = [];
  for (const font of FONT_ASSETS) {
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(assets, font.file));
    } catch {
      missing.push(font.file);
      continue;
    }
    const probe = bytes.subarray(0, Math.min(bytes.length, FONT_PROBE_BYTES));
    if (probe.length > 0 && binary.indexOf(probe) >= 0) {
      found.push({ name: font.name, license: font.license, evidence: `embedded ${font.file}` });
    }
  }
  return { found, missing };
}

/** 依 crate 與套件裡的檔案列出隨附元件，同名同授權只留一筆。 */
export function bundledComponents(crates: readonly Crate[], files: readonly string[]): Component[] {
  const out = new Map<string, Component>();
  const add = (component: Component) => {
    const key = `${component.name}|${component.license}`;
    if (!out.has(key)) out.set(key, component);
  };
  const names = new Set(crates.map(({ name }) => name));
  for (const [crate, components] of Object.entries(BY_CRATE)) {
    if (!names.has(crate)) continue;
    for (const component of components) add({ ...component, evidence: `crate ${crate}` });
  }
  for (const file of files) {
    const normalized = file.split(sep).join('/');
    for (const { pattern, name, license } of BY_FILE) {
      if (pattern.test(normalized)) add({ name, license, evidence: `file ${normalized}` });
    }
  }
  return [...out.values()];
}

/** 從 npm registry 的 attestations 回應取出 SLSA provenance 記的 git commit。 */
export function provenanceCommit(response: unknown): string | undefined {
  const attestations = (response as { attestations?: unknown }).attestations;
  if (!Array.isArray(attestations)) return undefined;
  for (const attestation of attestations as { predicateType?: string; bundle?: unknown }[]) {
    if (attestation.predicateType !== 'https://slsa.dev/provenance/v1') continue;
    const payload = (attestation.bundle as { dsseEnvelope?: { payload?: string } } | undefined)?.dsseEnvelope
      ?.payload;
    if (typeof payload !== 'string') continue;
    const statement = JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as {
      predicate?: { buildDefinition?: { resolvedDependencies?: { digest?: { gitCommit?: string } }[] } };
    };
    const commit = statement.predicate?.buildDefinition?.resolvedDependencies?.[0]?.digest?.gitCommit;
    if (typeof commit === 'string' && /^[0-9a-f]{40}$/.test(commit)) return commit;
  }
  return undefined;
}

function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(root, path));
    }
  };
  walk(root);
  return out.sort();
}

export interface PlatformReport {
  readonly platform: string;
  readonly commit: string;
  readonly crates: { readonly linked: number; readonly build: number };
  readonly files: readonly string[];
  readonly bundled: readonly Component[];
  readonly fonts_not_checked: readonly string[];
  readonly violations: readonly Finding[];
  readonly verdict: 'pass' | 'fail';
}

export interface JudgeInput {
  readonly platform: string;
  readonly commit: string;
  readonly linked: string;
  readonly all: string;
  readonly packageDir: string;
  readonly assets: string;
}

export function judgePlatform(input: JudgeInput): PlatformReport {
  const linked = parseCargoTree(readFileSync(input.linked, 'utf8'));
  const all = parseCargoTree(readFileSync(input.all, 'utf8'));
  if (linked.length === 0 || all.length < linked.length) throw new Error('cargo tree output looks incomplete');
  const crates = judgeCrates(linked, all);
  const files = listFiles(input.packageDir);
  const binaries = files.filter((file) => file.endsWith('.node'));
  if (binaries.length !== 1) throw new Error(`expected one .node file, found ${String(binaries.length)}`);
  const fonts = embeddedFonts(readFileSync(join(input.packageDir, binaries[0] ?? '')), input.assets);
  const bundled = [...bundledComponents(linked, files), ...fonts.found];
  const violations = [
    ...crates.violations,
    ...bundled
      .filter(({ license }) => !isAllowedLicense(license))
      .map(({ name, license }) => ({ name, version: '-', license, scope: 'bundled' as const })),
  ];
  return {
    platform: input.platform,
    commit: input.commit,
    crates: { linked: crates.linked, build: crates.build },
    files,
    bundled,
    fonts_not_checked: fonts.missing,
    violations,
    verdict: violations.length === 0 && fonts.missing.length === 0 ? 'pass' : 'fail',
  };
}

function option(args: readonly string[], name: string): string {
  const index = args.indexOf(`--${name}`);
  const value = index < 0 ? undefined : args[index + 1];
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

function main(args: readonly string[]): number {
  const [command, ...rest] = args;
  try {
    if (command === 'provenance' && rest.length === 1) {
      const commit = provenanceCommit(JSON.parse(readFileSync(rest[0] ?? '', 'utf8')));
      if (commit === undefined) throw new Error('no SLSA provenance commit in the attestations');
      process.stdout.write(`${commit}\n`);
      return 0;
    }
    if (command === 'judge') {
      const report = judgePlatform({
        platform: option(rest, 'platform'),
        commit: option(rest, 'commit'),
        linked: option(rest, 'linked'),
        all: option(rest, 'all'),
        packageDir: option(rest, 'package'),
        assets: option(rest, 'assets'),
      });
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return 0;
    }
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    return 2;
  }
  process.stderr.write(
    'usage: node evals/xberg/licenses.ts provenance <attestations.json>\n' +
      '       node evals/xberg/licenses.ts judge --platform <name> --commit <sha> --linked <file> --all <file> --package <dir> --assets <dir>\n',
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
