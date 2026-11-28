import { createHash } from 'node:crypto';
import {
  readBook,
  recordStage,
  stageFingerprint,
  updateBook,
  withBookLock,
  type Book,
  type BookConfig,
} from './book.ts';
import { checkBookPatterns, withBookPatterns } from './book-patterns.ts';
import { checkBudget } from './budget.ts';
import { applyHuman, withSeries } from './human.ts';
import {
  chapterCount,
  chapterLevels,
  chapterMap,
  checkedLevel,
  levelFindings,
  levelOf,
  parseChapters,
} from './chapters.ts';
import { hitCount, scanBody, type PiiRules } from './egress/gate.ts';
import { TomeError } from './errors.ts';
import { bookSummary, entityCards, type EntityCard } from './entities.ts';
import {
  breakEven,
  estimateRequest,
  outputTokens,
  sumEstimates,
  type CacheSetting,
  type CacheTtl,
  type Calibration,
  type Estimate,
} from './estimate.ts';
import { fieldUnits } from './fields.ts';
import { fieldedFindings } from './status.ts';
import { readDocument } from './extract.ts';
import { finding, type Finding } from './findings.ts';
import type { IrDocument } from './ir.ts';
import { loadTargetLanguage } from './language.ts';
import { loadCalibration, recordEstimate, spentUsd, type CalibrationRow } from './ledger.ts';
import { packHash, type LocalizedTerm, type ResolvedPack } from './pack.ts';
import { feedbackSentences, fillSentence, promptHash, staticPrefix } from './prompt.ts';
import {
  findModel,
  loadProvider,
  priceFinding,
  retentionDays,
  thinkingParams,
  usd,
  type LoadedProvider,
  type Provider,
  type ProviderModel,
  type RequestMode,
  type ThinkingParams,
} from './provider.ts';
import { openBookStore, type Store } from './store.ts';
import { escapeAttribute, escapeText, unitTag } from './tags.ts';
import { buildUnits, syncUnits, type TranslationUnit } from './units.ts';
import { bookTerms, hitTerms, loadBookPack, visibleText } from './verify.ts';
import { piiFindings, workspaceModel, workspacePii, workspaceTargetLang } from './workspace.ts';

// 把單位組成請求（白皮書 §5.7、ADR-0103）。這裡只組資料與估價，不連網。

/** 一個請求約這麼多字元，用字元數是因為各家 token 計法不同（TC-5）。 */
export const REQUEST_CHARS = 6000;
/**
 * 一個請求最多這麼多個單位，同一組不拆。是提案：規則書的短格子讓一個請求多達 161 個單位，
 * 出事時整個請求都要重送（ADR-0114）。
 */
export const REQUEST_UNITS = 40;
/** 上文約這麼多字元。 */
export const CONTEXT_CHARS = 800;
export const MIN_MAX_TOKENS = 1024;
/** 模型要翻完才停，`max_tokens` 留到預估輸出的 2 倍（ADR-0103）。Pass 0 也用（ADR-0118）。 */
export const OUTPUT_ROOM = 2;
/**
 * 每個單位在輸出多要的 token，例如 `<s id>` 的標籤。依字元預估的輸出沒算到它，短格子的請求
 * 因此被截斷。是提案，取 M2 兩本書帳本擬合的較大者（ADR-0114）。
 */
export const UNIT_OUTPUT_TOKENS = 16;

/** 每個 `<pc>` 在輸出多要的 token：`<pc id="1">` 加 `</pc>` 約 9 個。是提案（ADR-0116）。 */
export const PAIRED_OUTPUT_TOKENS = 10;

function pairedCount(units: readonly TranslationUnit[]): number {
  return units.reduce((total, { formats }) => total + (formats?.paired.length ?? 0), 0);
}

export interface PlannedRequest {
  readonly id: string;
  /** 依送出的順序，`<s>` 的編號就是這裡的位置加 1。 */
  readonly units: readonly TranslationUnit[];
  /** 已經跳脫，可以直接放進 `<context>`。 */
  readonly context: string;
}

function charsOf(units: readonly TranslationUnit[]): number {
  return units.reduce((total, { source }) => total + source.length, 0);
}

/** 同一組的單位不拆開，就算它們在閱讀順序上不相鄰（ADR-0029）。 */
function groupsOf(units: readonly TranslationUnit[]): TranslationUnit[][] {
  const groups = new Map<string, TranslationUnit[]>();
  const list: TranslationUnit[][] = [];
  for (const unit of units) {
    const existing = unit.group === undefined ? undefined : groups.get(unit.group);
    if (existing !== undefined) {
      existing.push(unit);
      continue;
    }
    const group = [unit];
    list.push(group);
    if (unit.group !== undefined) groups.set(unit.group, group);
  }
  return list;
}

/** 同一組沒有一起送的單位。重送與對半拆時才會有（ADR-0104 第 29 項）。 */
function restOfGroups(units: readonly TranslationUnit[], sent: readonly TranslationUnit[]): TranslationUnit[] {
  const going = new Set(sent.map(({ unit_id }) => unit_id));
  const groups = new Set(sent.flatMap(({ group }) => (group === undefined ? [] : [group])));
  if (groups.size === 0) return [];
  return units.filter(({ group, unit_id }) => group !== undefined && groups.has(group) && !going.has(unit_id));
}

/**
 * 同一組沒送的單位排在最前面，超過上限時留前面的部分，表頭才留得住（ADR-0104 第 29 項）。
 * 剩下的空間給同一章前面看得到的文字。佔位符拿掉，只用來理解語意，不用翻譯（ADR-0103）。
 */
function contextOf(
  units: readonly TranslationUnit[],
  sent: readonly TranslationUnit[],
  chapterOf: (unit: TranslationUnit) => number,
): string {
  const [first] = sent;
  if (first === undefined) return '';
  const rest = restOfGroups(units, sent);
  const shown = new Set(rest.map(({ unit_id }) => unit_id));
  const head = rest.map(({ masked }) => visibleText(masked)).join('\n').slice(0, CONTEXT_CHARS);
  const room = head === '' ? CONTEXT_CHARS : CONTEXT_CHARS - head.length - 1;
  const chapter = chapterOf(first);
  const lines: string[] = [];
  let size = 0;
  for (let at = units.indexOf(first) - 1; at >= 0 && size < room; at -= 1) {
    const unit = units[at];
    if (unit === undefined || chapterOf(unit) !== chapter) break;
    if (shown.has(unit.unit_id)) continue;
    const line = visibleText(unit.masked);
    lines.unshift(line);
    size += line.length + 1;
  }
  const before = room > 0 ? lines.join('\n').slice(-room) : '';
  return escapeText([head, before].filter((part) => part !== '').join('\n'));
}

/** 拿請求的一部分組成新的請求。上下文要重算，同一組的單位可能剛好被分開。 */
export function partOfRequest(
  units: readonly TranslationUnit[],
  id: string,
  part: readonly TranslationUnit[],
  chapterOf: (unit: TranslationUnit) => number,
): PlannedRequest {
  return { id, units: part, context: contextOf(units, part, chapterOf) };
}

/** 依單位數對半拆，前半多一個。單一單位拆不了，回傳的還是一個（ADR-0104 第 12 項）。 */
export function splitRequest(
  units: readonly TranslationUnit[],
  request: PlannedRequest,
  chapterOf: (unit: TranslationUnit) => number,
): PlannedRequest[] {
  const middle = Math.ceil(request.units.length / 2);
  return [request.units.slice(0, middle), request.units.slice(middle)]
    .filter((part) => part.length > 0)
    .map((part, index) => partOfRequest(units, `${request.id}.${index + 1}`, part, chapterOf));
}

/**
 * 依閱讀順序組請求。`wanted` 決定哪些單位要送，其他單位只當上文。
 * 請求不跨章，字元與單位數都有上限，單一組超過上限時自成一個請求（ADR-0029、ADR-0114）。
 * `separate` 是評測用的：一組一個請求，每組都帶自己前面的文字（ADR-0139）。
 */
export function planRequests(
  units: readonly TranslationUnit[],
  chapterOf: (unit: TranslationUnit) => number,
  wanted: (unit: TranslationUnit) => boolean = () => true,
  separate = false,
): PlannedRequest[] {
  const requests: PlannedRequest[] = [];
  let current: TranslationUnit[] = [];
  let chapter: number | undefined;
  const flush = (): void => {
    if (current.length === 0) return;
    requests.push(partOfRequest(units, `r${requests.length + 1}`, current, chapterOf));
    current = [];
  };
  for (const group of groupsOf(units.filter((unit) => unit.needs_llm && wanted(unit)))) {
    const [first] = group;
    if (first === undefined) continue;
    const groupChapter = chapterOf(first);
    const full =
      charsOf(current) + charsOf(group) > REQUEST_CHARS || current.length + group.length > REQUEST_UNITS;
    if (groupChapter !== chapter || full || separate) flush();
    chapter = groupChapter;
    current.push(...group);
  }
  flush();
  return requests;
}

/** 一批最多這麼多字元原文，算法跟請求一樣。是提案，等真實請求量過（ADR-0107 第 3 項）。 */
export const BATCH_CHARS = 100_000;

function requestChars({ units }: PlannedRequest): number {
  return charsOf(units);
}

/** 依章分段。請求不跨章，所以同一章的請求一定相鄰（ADR-0103）。 */
function chaptersOf(
  requests: readonly PlannedRequest[],
  chapterOf: (unit: TranslationUnit) => number,
): PlannedRequest[][] {
  const chapters: PlannedRequest[][] = [];
  let chapter: number | undefined;
  for (const request of requests) {
    const [first] = request.units;
    const current = first === undefined ? chapter : chapterOf(first);
    const last = chapters.at(-1);
    if (last === undefined || current !== chapter) chapters.push([request]);
    else last.push(request);
    chapter = current;
  }
  return chapters;
}

/**
 * 照閱讀順序把整章放進同一批，加入下一章會超過上限時先切開。單一章超過上限時，
 * 才在請求的邊界切成幾批，每批至少一個請求（ADR-0099 第 22 項、ADR-0107 第 3 項）。
 * `used` 是第一批已經放進去的字元，重送的請求排在最前面，一起受上限（ADR-0107 第 5 項）。
 */
export function planBatches(
  requests: readonly PlannedRequest[],
  chapterOf: (unit: TranslationUnit) => number,
  limit: number = BATCH_CHARS,
  used = 0,
): PlannedRequest[][] {
  const batches: PlannedRequest[][] = [];
  let current: PlannedRequest[] = [];
  let size = used;
  const flush = (): void => {
    if (current.length > 0 || batches.length === 0) batches.push(current);
    current = [];
    size = 0;
  };
  for (const chapter of chaptersOf(requests, chapterOf)) {
    const chars = chapter.reduce((total, request) => total + requestChars(request), 0);
    if (size + chars <= limit) {
      current.push(...chapter);
      size += chars;
      continue;
    }
    if (current.length > 0 || size > 0) flush();
    if (chars <= limit) {
      current.push(...chapter);
      size = chars;
      continue;
    }
    for (const request of chapter) {
      const next = requestChars(request);
      if (current.length > 0 && size + next > limit) flush();
      current.push(request);
      size += next;
    }
    flush();
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export interface FeedbackItem {
  /** 驗證的代碼，對應 `prompts/feedback.yaml` 的一句話。 */
  readonly code: string;
  readonly detail: Readonly<Record<string, string>>;
}

/** 依 `unit_id`。上次的問題，存在 `issue`，所以中斷之後還在。 */
export type Feedback = ReadonlyMap<string, readonly FeedbackItem[]>;

/** 一個請求的活躍實體（ADR-0120）。 */
export type ActiveEntities = (request: PlannedRequest) => readonly LocalizedTerm[];

export interface MessageContext {
  /** 這本書適用的詞條，含鎖定的實體卡（ADR-0120）。 */
  readonly terms: readonly LocalizedTerm[];
  readonly pack: ResolvedPack;
  readonly feedback?: Feedback;
  /** 沒給就沒有 `<recent>`。 */
  readonly recent?: ActiveEntities;
}

const ATTRIBUTES = ['gender', 'pronoun', 'register'] as const;

/** `<glossary>` 與 `<recent>` 的一行。屬性順序固定、沒有的不寫，規則包的詞條跟以前逐字相同（ADR-0120）。 */
function termLine({ text, term, attributes }: LocalizedTerm): string {
  const extra = ATTRIBUTES.map((name) => {
    const value = attributes?.[name];
    return value === undefined ? '' : ` ${name}="${escapeAttribute(value)}"`;
  }).join('');
  return `<term source="${escapeAttribute(text)}" target="${escapeAttribute(term.target)}"${extra}/>`;
}

function glossaryBlock(units: readonly TranslationUnit[], terms: readonly LocalizedTerm[]): string | null {
  const hits = new Map(units.flatMap((unit) => hitTerms(unit, terms)).map((hit) => [hit.text, hit]));
  if (hits.size === 0) return null;
  return `<glossary>\n${[...hits.values()].map(termLine).join('\n')}\n</glossary>`;
}

function recentBlock(request: PlannedRequest, recent: ActiveEntities | undefined): string | null {
  const found = recent?.(request) ?? [];
  return found.length === 0 ? null : `<recent>\n${found.map(termLine).join('\n')}\n</recent>`;
}

/** 往前看幾個區塊。白皮書 §5.6 的數字。 */
export const ACTIVE_BLOCKS = 5;
/** 最多幾張，離請求最近的優先。是提案（ADR-0120）。 */
export const ACTIVE_LIMIT = 10;

/**
 * 活躍實體（白皮書 §5.6、ADR-0120）：請求第一個單位之前、同一章的 5 個區塊裡命中、有性別或代名詞的卡，
 * 扣掉這批已經命中的。表格的儲存格同一個區塊算一個。是為了選對代名詞，沒有這兩項的卡幫不上忙。
 */
export function activeEntities(
  units: readonly TranslationUnit[],
  terms: readonly LocalizedTerm[],
  chapterOf: (unit: TranslationUnit) => number,
): ActiveEntities {
  const people = terms.filter(({ attributes }) => attributes?.gender !== undefined || attributes?.pronoun !== undefined);
  const position = new Map(units.map(({ unit_id }, index) => [unit_id, index]));
  return ({ units: sent }) => {
    const [first] = sent;
    if (first === undefined || people.length === 0) return [];
    const taken = new Set(sent.flatMap((unit) => hitTerms(unit, people)).map(({ text }) => text));
    const chapter = chapterOf(first);
    const blocks = new Set<string>();
    const found: LocalizedTerm[] = [];
    for (let at = (position.get(first.unit_id) ?? 0) - 1; at >= 0; at -= 1) {
      const unit = units[at];
      if (unit === undefined || chapterOf(unit) !== chapter) break;
      if (!blocks.has(unit.block_id) && blocks.size === ACTIVE_BLOCKS) break;
      blocks.add(unit.block_id);
      for (const hit of hitTerms(unit, people)) {
        if (taken.has(hit.text)) continue;
        taken.add(hit.text);
        found.push(hit);
      }
    }
    return found.slice(0, ACTIVE_LIMIT);
  };
}

/** 只列這批出現、有寫 `style` 的角色，寫在 `user` 才不會動到靜態前綴。 */
function rolesBlock(units: readonly TranslationUnit[], pack: ResolvedPack): string | null {
  const used = new Set(units.map(({ role }) => role));
  const lines = pack.roles.flatMap(({ pack: owner, name, style }) => {
    const role = `${owner}:${name}`;
    if (style === undefined || !used.has(role)) return [];
    return [`<role name="${escapeAttribute(role)}">${escapeText(style)}</role>`];
  });
  return lines.length === 0 ? null : `<roles>\n${lines.join('\n')}\n</roles>`;
}

/** 只有說明，不放上次的譯文。`id` 是單位在這個請求的編號（ADR-0104 第 16 項）。 */
function feedbackBlock(units: readonly TranslationUnit[], feedback: Feedback): string | null {
  const sentences = feedbackSentences();
  const lines = units.flatMap(({ unit_id }, index) =>
    (feedback.get(unit_id) ?? []).map(({ code, detail }) => {
      const sentence = fillSentence(sentences[code] ?? '', detail);
      return `<problem id="${index + 1}">${escapeText(sentence)}</problem>`;
    }),
  );
  return lines.length === 0 ? null : `<feedback>\n${lines.join('\n')}\n</feedback>`;
}

export function userMessage(request: PlannedRequest, { terms, pack, feedback, recent }: MessageContext): string {
  const { units, context } = request;
  const parts = [
    context === '' ? null : `<context>\n${context}\n</context>`,
    glossaryBlock(units, terms),
    recentBlock(request, recent),
    rolesBlock(units, pack),
    feedback === undefined ? null : feedbackBlock(units, feedback),
    units.map(({ role, masked }, index) => unitTag(String(index + 1), role, masked)).join('\n'),
  ];
  return parts.filter((part) => part !== null).join('\n\n');
}

/** 帶快取斷點的靜態前綴（ADR-0135）。 */
export interface SystemBlock {
  readonly type: 'text';
  readonly text: string;
  readonly cache_control: { readonly type: 'ephemeral'; readonly ttl: CacheTtl };
}

export interface MessagesBody extends ThinkingParams {
  readonly model: string;
  readonly max_tokens: number;
  /** 沒開快取是字串，跟 ADR-0135 之前一樣；開了是一塊帶斷點的文字。SDK 的型別要可變的陣列。 */
  readonly system: string | [SystemBlock];
  readonly messages: readonly [{ readonly role: 'user'; readonly content: string }];
}

export interface BodyOptions {
  readonly prefix: string;
  readonly user: string;
  readonly model: ProviderModel;
  readonly provider: Provider;
  /** 開快取時，斷點只有一個，在靜態前綴的結尾（ADR-0135）。 */
  readonly cache?: CacheSetting | null;
}

/**
 * 請求的 `max_tokens`。思考也吃它，所以用含思考的預估輸出（ADR-0103），再加上每個單位的標籤（ADR-0114）
 * 與每個 `<pc>`（ADR-0116）。只是上限，計費看實際產生的 token，估價不用這個數字。
 */
export function maxTokens(provider: Provider, model: ProviderModel, units: readonly TranslationUnit[]): number {
  const expected = outputTokens(provider, model, charsOf(units)) + UNIT_OUTPUT_TOKENS * units.length;
  const tags = PAIRED_OUTPUT_TOKENS * pairedCount(units);
  return Math.max(MIN_MAX_TOKENS, Math.ceil((expected + tags) * OUTPUT_ROOM));
}

/** 組成 Messages API 的內容。`user` 每個請求都不同，放在斷點之後。 */
export function requestBody({ units }: PlannedRequest, { prefix, user, model, provider, cache = null }: BodyOptions): MessagesBody {
  const system: MessagesBody['system'] =
    cache === null ? prefix : [{ type: 'text', text: prefix, cache_control: { type: 'ephemeral', ttl: cache.ttl } }];
  return {
    model: model.id,
    max_tokens: maxTokens(provider, model, units),
    system,
    messages: [{ role: 'user', content: user }],
    ...thinkingParams(model),
  };
}

/** 目前只接 Anthropic（ADR-0080）。 */
export const PROVIDER_ID = 'anthropic';
export const ESTIMATE_STAGE = 'estimate';

export interface SizedRequest {
  readonly body: MessagesBody;
  readonly sourceChars: number;
  readonly estimate: Estimate;
}

export interface SizeOptions extends MessageContext {
  readonly prefix: string;
  readonly model: ProviderModel;
  readonly provider: Provider;
  readonly mode: RequestMode;
  /** 試翻量到的倍數與快取，沒有是 null（ADR-0135）。 */
  readonly calibration?: Calibration | null;
  readonly cache?: CacheSetting | null;
}

/** 組成請求內容並估價。實際送出與估價走同一段，數字才對得起來。 */
export function sizeRequest(request: PlannedRequest, options: SizeOptions): SizedRequest {
  const { prefix, model, provider, mode, calibration = null, cache = null } = options;
  const user = userMessage(request, options);
  const sourceChars = charsOf(request.units);
  return {
    body: requestBody(request, { prefix, user, model, provider, cache }),
    sourceChars,
    estimate: estimateRequest(
      provider,
      model,
      { prefixChars: prefix.length, userChars: user.length, sourceChars, units: request.units.length },
      mode,
      { calibration, cache },
    ),
  };
}

/** 試翻量到的命中率高過損益兩平點，主翻譯才開快取，TTL 跟試翻相同（ADR-0135）。 */
export function cacheOf(calibration: CalibrationRow | null, model: ProviderModel, mode: RequestMode): CacheSetting | null {
  if (calibration === null || calibration.cache_ttl === null || calibration.cache_hit_rate === null) return null;
  const ttl = calibration.cache_ttl;
  return calibration.cache_hit_rate > breakEven(model, mode, ttl) ? { ttl, hitRate: calibration.cache_hit_rate } : null;
}

/** 估價怎麼校準的，`tome estimate` 印出來：用了幾個請求、命中率、損益兩平點，只有數字。 */
function calibrationFindings(plan: BookPlan): Finding[] {
  const { calibration, model, mode, cache } = plan;
  if (calibration === null) return plan.requests.length === 0 ? [] : [finding('estimate.uncalibrated', 'info')];
  const used = [finding('estimate.calibrated', 'info', { requests: String(calibration.requests) })];
  const { cache_ttl: ttl, cache_hit_rate: rate } = calibration;
  if (ttl === null || rate === null) return used;
  return [...used, finding(cache === null ? 'estimate.cache_off' : 'estimate.cache_on', 'info', cacheParams(rate, model, mode, ttl))];
}

/** 命中率與損益兩平點是百分比，TTL 另外給分鐘數，訊息用得到（ADR-0135）。 */
export function cacheParams(rate: number, model: ProviderModel, mode: RequestMode, ttl: CacheTtl): Record<string, string> {
  const percent = (share: number): string => String(Math.round(share * 100));
  return { rate: percent(rate), break_even: percent(breakEven(model, mode, ttl)), ttl, minutes: ttl === '1h' ? '60' : '5' };
}

export interface BookPlan {
  readonly mode: RequestMode;
  readonly model: ProviderModel;
  /** `tome.yaml` 的 `fallback_model`，拒答時改送（白皮書 §5.7）。 */
  readonly fallback: ProviderModel | null;
  readonly provider: LoadedProvider;
  readonly requests: readonly PlannedRequest[];
  readonly bodies: readonly MessagesBody[];
  readonly unitCount: number;
  /** 範圍內不需翻譯、原樣保留的單位，跟 `tome translate` 的總數對得起來（ADR-0111）。 */
  readonly keptCount: number;
  /** 範圍內在本機欄位化的單位，不算原樣保留（ADR-0121）。 */
  readonly fieldedCount: number;
  readonly chars: number;
  readonly estimate: Estimate;
  /** 單位、模型、回退模型、價格、範圍、預算、提示、規則包、來源語言與模式的內容指紋（ADR-0103、ADR-0104、ADR-0106）。 */
  readonly fingerprint: string;
  /** 全書依閱讀順序的單位，上文要用。 */
  readonly units: readonly TranslationUnit[];
  readonly chapterOf: (unit: TranslationUnit) => number;
  readonly inScope: (unit: TranslationUnit) => boolean;
  /** `book.yaml` 的範圍，沒設是 null。 */
  readonly chapters: string | null;
  /** 依第幾層分章（ADR-0115）。 */
  readonly level: number;
  /** 書籤有兩層以上時說明各層數量的發現，只有數字。 */
  readonly levelFindings: readonly Finding[];
  readonly prefix: string;
  /** 併進書的額外模式之後的規則包（ADR-0124）。 */
  readonly pack: ResolvedPack;
  /** `book.yaml` 的額外模式有幾個，沒寫是 0。 */
  readonly bookPatterns: number;
  readonly terms: readonly LocalizedTerm[];
  readonly recent: ActiveEntities;
  /** 這本書在這個模型與模式的校準，沒試翻過是 null（ADR-0135）。 */
  readonly calibration: CalibrationRow | null;
  /** 請求帶不帶 `cache_control`：試翻一律帶，主翻譯要命中率過損益兩平點（ADR-0135）。 */
  readonly cache: CacheSetting | null;
  /** 一段一個請求，只有評測會開（ADR-0139）。 */
  readonly separate: boolean;
}

/**
 * 只給評測用的選項（`tools/eval.ts`，ADR-0139）。CLI 不傳，使用者碰不到，也不進設定檔。
 */
export interface EvalVariant {
  /** 換掉指令（`prompts/translate.md`）的文字，例如維護者審過的中文版本。 */
  readonly instructions?: string;
  /** 開思考：送自適應思考。 */
  readonly thinking?: 'adaptive';
  /** 一段一個請求，每段帶自己前面的文字當上下文。 */
  readonly separate?: boolean;
}

/** 評測開思考時估價的輸出倍數。思考的 token 沒量過，是提案，取大一點讓 30 美元的把關有意義（ADR-0139）。 */
export const EVAL_THINKING_FACTOR = 4;

/** 試翻與評測的計畫：不套校準，快取照呼叫的人給的設定（ADR-0135、ADR-0139）。 */
export interface PlanOverride {
  readonly cache: CacheSetting | null;
  readonly variant?: EvalVariant;
}

export interface PlanResult {
  /** 規則包讀不全或模式逾時是 null，理由在 `findings`。 */
  readonly plan: BookPlan | null;
  readonly findings: readonly Finding[];
}

/** 要送的單位。`FAILED_QA` 這類要等人處理，`IN_FLIGHT` 已經送出去了，都不算（白皮書 §6.2）。 */
function pendingUnits(store: Store): ReadonlySet<string> {
  const rows = store.all<{ unit_id: string }>(
    "SELECT unit_id FROM unit WHERE state IN ('PENDING', 'QUEUED', 'STALE')",
  );
  return new Set(rows.map(({ unit_id }) => unit_id));
}

/** 組出這本書還要送的請求。單位寫進 `book.db`，其他什麼都不動。 */
export async function planBook(
  home: string,
  book: Book,
  store: Store,
  mode: RequestMode,
  override?: PlanOverride,
): Promise<PlanResult> {
  const modelId = workspaceModel(home, 'translator_model');
  if (modelId === undefined) throw new TomeError('model.missing');
  const provider = loadProvider(PROVIDER_ID);
  const variant = override?.variant ?? {};
  const found = findModel(provider.profile, modelId);
  // 評測開思考：只在這次的計畫裡換掉，供應商檔不動（ADR-0139）。
  const model: ProviderModel =
    variant.thinking === undefined ? found : { ...found, thinking: { mode: variant.thinking, output_factor: EVAL_THINKING_FACTOR } };
  const separate = variant.separate === true;
  const fallbackId = workspaceModel(home, 'fallback_model');
  const fallback = fallbackId === undefined ? null : findModel(provider.profile, fallbackId);
  const document = readDocument(home, book.slug);
  const cards = entityCards(store);
  const { pack: packOnly, terms, findings: loaded } = loadBookPack(home, book, cards);
  if (packOnly === null) return { plan: null, findings: loaded };
  // 書的額外模式先查再併，編不過或重複就不組單位（ADR-0124）。
  const bookPatterns = book.config.patterns ?? [];
  const checked = [...loaded, ...checkBookPatterns(bookPatterns)];
  if (checked.some(({ level }) => level === 'fail')) return { plan: null, findings: checked };
  const pack = withBookPatterns(packOnly, bookPatterns);
  const counted = bookPatterns.length === 0 ? [] : [finding('book.patterns', 'info', { count: String(bookPatterns.length) })];
  const packFindings = [...checked, ...counted, ...pendingFindings(book.slug, cards)];
  const { source_lang: sourceLang } = book.config;
  const { units: built, findings } = await buildUnits(document, pack, sourceLang, terms);
  if (findings.some(({ level }) => level === 'fail')) return { plan: null, findings };
  const { profile: language } = loadTargetLanguage(workspaceTargetLang(home));
  // 整塊對得上的數值塊在本機用詞條翻好，不送 LLM；譯名會變，每次都重算（ADR-0121）。
  const fielded = fieldUnits(built, { pack, sourceLang, terms, names: bookTerms([], cards), language });
  const units = built.map((unit) => {
    const local = fielded.get(unit.unit_id);
    return local === undefined ? unit : { ...unit, needs_llm: false, fielded: local };
  });
  syncUnits(store, units);
  // 重寫過的單位與欄位化的譯文都在這裡套回人工譯文（ADR-0125）。
  withSeries(home, book.slug, (series) => applyHuman(store, series, book.slug));

  const level = checkedLevel(document, levelOf(book));
  const chapters = chapterMap(document, level);
  const { chapters: spec } = book.config;
  const chosen = spec === undefined ? null : parseChapters(spec, chapterCount(document, level));
  const chapterOf = (unit: TranslationUnit): number => chapters.get(unit.block_id) ?? 0;
  const inScope = (unit: TranslationUnit): boolean => chosen === null || chosen.has(chapterOf(unit));
  const pending = pendingUnits(store);
  const requests = planRequests(units, chapterOf, (unit) => pending.has(unit.unit_id) && inScope(unit), separate);

  const prefix = staticPrefix(language, pack, bookSummary(store), variant.instructions);
  const recent = activeEntities(units, terms, chapterOf);
  const calibration = override === undefined ? loadCalibration(store, model.id, mode) : null;
  const cache = override === undefined ? cacheOf(calibration, model, mode) : override.cache;
  const factors = calibration === null ? null : { input: calibration.input_factor, output: calibration.output_factor };
  const sized = requests.map((request) =>
    sizeRequest(request, { prefix, terms, pack, recent, model, provider: provider.profile, mode, calibration: factors, cache }),
  );
  const locked = cardsDigest(cards);
  const planned = requests.flatMap((request) => request.units);
  // 算範圍內全部的單位，不是還沒翻的：翻到一半中斷時，續跑不用重新確認（ADR-0054）。
  const scope = units.filter((unit) => unit.needs_llm && inScope(unit));
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        scope.map(({ unit_id, masked }) => [unit_id, masked]),
        model.id,
        fallback?.id ?? null,
        provider.hash,
        spec ?? null,
        book.config.budget_usd ?? null,
        promptHash(prefix),
        packHash(pack),
        book.config.source_lang,
        mode,
        // 同一個範圍在不同層級指到不同的章。沒設層級時不加，舊的確認才不會失效（ADR-0115）。
        ...(book.config.chapter_level === undefined ? [] : [book.config.chapter_level]),
        // 鎖定的實體卡改了，請求就不同。沒有卡時不加（ADR-0120）；提要在靜態前綴裡，提示的雜湊已經算到。
        ...(locked === null ? [] : [locked]),
        // 試翻校準過，估價與快取就不同。沒有校準時不加，舊的確認才不會失效（ADR-0135）。
        ...(calibration === null ? [] : [calibration]),
      ]),
    )
    .digest('hex');
  return {
    plan: {
      mode,
      model,
      fallback,
      provider,
      requests,
      bodies: sized.map(({ body }) => body),
      unitCount: planned.length,
      keptCount: units.filter((unit) => !unit.needs_llm && unit.fielded === undefined && inScope(unit)).length,
      fieldedCount: units.filter((unit) => unit.fielded !== undefined && inScope(unit)).length,
      chars: sized.reduce((total, { sourceChars }) => total + sourceChars, 0),
      estimate: sumEstimates(sized.map(({ estimate }) => estimate)),
      fingerprint,
      units,
      chapterOf,
      inScope,
      chapters: spec ?? null,
      level,
      levelFindings: levelFindings(book.slug, document, level),
      prefix,
      pack,
      bookPatterns: bookPatterns.length,
      terms,
      recent,
      calibration,
      cache,
      separate,
    },
    findings: packFindings,
  };
}

/** 鎖定實體卡的雜湊，進估價的指紋（ADR-0120）。沒有鎖定的卡是 null。 */
function cardsDigest(cards: readonly EntityCard[]): string | null {
  const locked = cards
    .filter(({ status, target }) => status === 'locked' && target !== null)
    .map(({ source, target, gender, pronoun, register, keep_source, match }) => [
      source,
      target,
      gender,
      pronoun,
      register,
      keep_source,
      match,
    ]);
  return locked.length === 0 ? null : createHash('sha256').update(JSON.stringify(locked)).digest('hex');
}

/** 還有要人審的卡時提醒，只印筆數，不擋翻譯；擋下是 `tome run` 的關卡（ADR-0119 第 2 項、ADR-0120）。 */
export function pendingFindings(slug: string, cards: readonly EntityCard[]): Finding[] {
  const count = cards.filter(({ status }) => status === 'proposed' || status === 'failed').length;
  return count === 0 ? [] : [finding('glossary.pending', 'warn', { book: slug, count: String(count) })];
}

function planData(plan: BookPlan): Readonly<Record<string, unknown>> {
  return {
    mode: plan.mode,
    model: plan.model.id,
    requests: plan.requests.length,
    units: plan.unitCount,
    kept: plan.keptCount,
    fielded: plan.fieldedCount,
    chars: plan.chars,
    low_usd: plan.estimate.low_usd,
    high_usd: plan.estimate.high_usd,
    retention_days: planRetention(plan.mode, plan),
    chapter_level: plan.level,
    book_patterns: plan.bookPatterns,
    calibrated: plan.calibration !== null,
    cache_ttl: plan.cache?.ttl ?? null,
  };
}

function planParams(plan: BookPlan): Readonly<Record<string, string>> {
  return {
    model: plan.model.id,
    requests: String(plan.requests.length),
    units: String(plan.unitCount),
    kept: String(plan.keptCount),
    chars: String(plan.chars),
    low: usd(plan.estimate.low_usd),
    high: usd(plan.estimate.high_usd),
  };
}

/** 估價會送到的模型：主模型，加上拒答時改送的模型。 */
export interface RetentionPlan {
  readonly model: ProviderModel;
  readonly fallback: ProviderModel | null;
  readonly provider: LoadedProvider;
}

/** 這次估價的資料在供應商端最長保留幾天；`--json` 的 `retention_days` 也用它（ADR-0145）。 */
export function planRetention(mode: RequestMode, { model, fallback, provider }: RetentionPlan): number | null {
  return retentionDays(provider.profile, mode, fallback === null ? [model] : [model, fallback]);
}

/**
 * 估價時說資料在供應商端留多久（DC-3）。天數取模式與模型較長的那個；即時模式沒登記天數時，
 * 只說以供應商的政策為準。翻譯、試翻與 Pass 0 的估價共用（ADR-0132、ADR-0145）。
 */
export function retentionFinding(mode: RequestMode, plan: RetentionPlan): Finding {
  const days = planRetention(mode, plan);
  if (days === null) return finding('estimate.retention_realtime', 'info');
  return finding(mode === 'batch' ? 'estimate.retention' : 'estimate.retention_realtime_days', 'info', {
    retention: String(days),
  });
}

export interface EstimateOptions {
  readonly home: string;
  readonly slug: string;
  /** 使用者打的字，這裡才驗證。 */
  readonly budget?: string | undefined;
  readonly chapters?: string | undefined;
  /** `--chapter-level`，使用者打的字（ADR-0115）。 */
  readonly chapterLevel?: string | undefined;
  readonly confirm: boolean;
  /** 不存進 `book.yaml`，只隨確認記在指紋裡（ADR-0104）。 */
  readonly mode: RequestMode;
  readonly today?: Date;
}

export interface PlanOutcome {
  readonly data: Readonly<Record<string, unknown>>;
  readonly findings: readonly Finding[];
}

export function parseBudget(value: string): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new TomeError('budget.invalid', { value });
  return amount;
}

/** 整數才收，`2.5`、`02x` 這類照原樣回報。 */
function parseLevel(document: IrDocument, value: string): number {
  if (!/^[0-9]+$/.test(value)) {
    throw new TomeError('chapter_level.invalid', { value, levels: String(chapterLevels(document)) });
  }
  return checkedLevel(document, Number(value));
}

/**
 * 這次指定的預算、層級與範圍，先驗證，都對了才寫進 `book.yaml`。換了層級，已存的範圍會指到別的章，
 * 所以要一起給 `--chapters`（ADR-0115）。
 */
function chosenSettings(home: string, book: Book, options: BookSettings): Partial<BookConfig> {
  const { budget, chapters, chapterLevel } = options;
  const patch: { budget_usd?: number; chapters?: string; chapter_level?: number } = {};
  if (budget !== undefined) patch.budget_usd = parseBudget(budget);
  let level = levelOf(book);
  if (chapterLevel !== undefined) {
    const document = readDocument(home, book.slug);
    const chosen = parseLevel(document, chapterLevel);
    const saved = book.config.chapters;
    if (chosen !== level && saved !== undefined && chapters === undefined) {
      throw new TomeError('chapter_level.needs_chapters', { chapters: saved });
    }
    patch.chapter_level = chosen;
    level = chosen;
  }
  if (chapters !== undefined) {
    parseChapters(chapters, chapterCount(readDocument(home, book.slug), level));
    patch.chapters = chapters;
  }
  return patch;
}

/** 估價的中間值：區間的下限是它乘 `low`（ADR-0103）。 */
export function middleOf({ estimate, provider }: Pick<BookPlan, 'estimate' | 'provider'>): number {
  return estimate.low_usd / provider.profile.estimate.low;
}

function confirmation(
  store: Store,
  plan: BookPlan,
  budget: number | undefined,
  spent: number,
  confirm: boolean,
): { readonly confirmed: boolean; readonly findings: readonly Finding[] } {
  const confirmed = stageFingerprint(store, ESTIMATE_STAGE) === plan.fingerprint;
  if (budget === undefined) {
    if (confirm) return { confirmed: false, findings: [finding('estimate.no_budget', 'fail')] };
    return {
      confirmed: false,
      findings: [finding('estimate.no_budget', 'warn'), finding('estimate.not_confirmed', 'info')],
    };
  }
  const spending = { budget: usd(budget), spent: usd(spent) };
  const shown = finding('estimate.budget', 'info', spending);
  const { ok } = checkBudget({ budget_usd: budget, spent_usd: spent, in_flight_usd: 0, next_usd: plan.estimate.high_usd });
  if (confirm && !ok) {
    const over = finding('estimate.over_budget', 'fail', { ...spending, high: usd(plan.estimate.high_usd) });
    return { confirmed: false, findings: [shown, over] };
  }
  if (confirm) {
    recordStage(store, ESTIMATE_STAGE, plan.fingerprint);
    // 同一份估價再確認一次不另記，交付報告才不會多出一列沒有花費的（ADR-0123）。
    if (!confirmed) {
      const { mode, model, requests, estimate, calibration } = plan;
      // 中間值記下來，Q-6 拿它比，不用之後反推（ADR-0135）。
      const middle_usd = middleOf(plan);
      const calibrated = calibration !== null;
      recordEstimate(store, { stage: 'translate', mode, model: model.id, requests: requests.length, ...estimate, middle_usd, calibrated });
    }
    return { confirmed: true, findings: [shown, finding('estimate.confirmed', 'info')] };
  }
  const reminder = confirmed ? [] : [finding('estimate.not_confirmed', 'info')];
  return { confirmed, findings: [shown, ...reminder] };
}

/** 鎖住之後的本體，`tome run` 拿著鎖接著呼叫（ADR-0127）。 */
export async function estimateLocked(options: EstimateOptions): Promise<PlanOutcome> {
  const { home, slug, confirm, mode, today = new Date() } = options;
  const before = readBook(home, slug);
  const book = updateIfChosen(home, before, chosenSettings(home, before, options));
  const store = openBookStore(home, slug);
  try {
    const { plan, findings } = await planBook(home, book, store, mode);
    const warnings = [...findings, ...piiFindings(home)];
    if (plan === null) return { data: { book: slug, confirmed: false }, findings: warnings };
    const stale = priceFinding(plan.provider.profile, today);
    const prices = stale.level === 'warn' ? [stale] : [];
    const summary =
      plan.requests.length === 0
        ? [finding('estimate.nothing', 'info')]
        : [finding('estimate.done', 'info', planParams(plan)), retentionFinding(plan.mode, plan)];
    const budget = book.config.budget_usd;
    const spent = spentUsd(store);
    const { confirmed, findings: decided } = confirmation(store, plan, budget, spent, confirm);
    return {
      data: { book: slug, ...planData(plan), budget_usd: budget ?? null, spent_usd: spent, confirmed },
      findings: [
        ...summary,
        ...calibrationFindings(plan),
        ...fieldedFindings(plan.fieldedCount),
        ...plan.levelFindings,
        ...decided,
        ...warnings,
        ...prices,
      ],
    };
  } finally {
    store.close();
  }
}

function updateIfChosen(home: string, book: Book, patch: Partial<BookConfig>): Book {
  return Object.keys(patch).length === 0 ? book : updateBook(home, book, patch);
}

/** `--budget`、`--chapters`、`--chapter-level`，使用者打的字。 */
export type BookSettings = Pick<EstimateOptions, 'budget' | 'chapters' | 'chapterLevel'>;

/**
 * 驗證後寫進 `book.yaml`，跟 `tome estimate` 一樣。`tome run` 在解析之後就寫，停在 Pass 0 或審定時
 * 也記得，之後的 `tome run` 沿用（白皮書 §6.1、ADR-0127）。
 */
export function saveSettings(home: string, slug: string, settings: BookSettings): void {
  const book = readBook(home, slug);
  updateIfChosen(home, book, chosenSettings(home, book, settings));
}

/** `tome estimate`。在本機算，不連網（ADR-0035）。 */
export function estimateBook(options: EstimateOptions): Promise<PlanOutcome> {
  return withBookLock(options.home, options.slug, () => estimateLocked(options));
}

/** 這本書送出前要比對的清單。 */
export function piiRulesOf(home: string, book: Book): PiiRules {
  return { pii: workspacePii(home), exceptions: book.config.pii_exceptions ?? [] };
}

/** 跟真的送出時掃描同樣的內容：序列化後的完整請求。 */
function gateFindings(bodies: readonly MessagesBody[], rules: PiiRules): readonly Finding[] {
  const count = bodies.reduce((total, body) => total + hitCount(scanBody(JSON.stringify(body), rules)), 0);
  return count === 0 ? [] : [finding('translate.blocked', 'fail', { count: String(count) })];
}

async function dryRunLocked(home: string, slug: string, mode: RequestMode): Promise<PlanOutcome> {
  const book = readBook(home, slug);
  const store = openBookStore(home, slug);
  try {
    const { plan, findings } = await planBook(home, book, store, mode);
    if (plan === null) return { data: { book: slug }, findings };
    const prefixes = new Set(plan.bodies.map(({ system }) => JSON.stringify(system)));
    return {
      data: { book: slug, ...planData(plan) },
      findings: [
        finding('dry_run.done', 'info', planParams(plan)),
        ...fieldedFindings(plan.fieldedCount),
        ...(prefixes.size > 1 ? [finding('dry_run.prefix_unstable', 'fail')] : []),
        ...gateFindings(plan.bodies, piiRulesOf(home, book)),
        ...findings,
      ],
    };
  } finally {
    store.close();
  }
}

/** `tome translate --dry-run`：組出所有請求但不送出，閘門照樣檢查（ADR-0040、白皮書 §8.1）。 */
export function dryRunBook(home: string, slug: string, mode: RequestMode): Promise<PlanOutcome> {
  return withBookLock(home, slug, () => dryRunLocked(home, slug, mode));
}
