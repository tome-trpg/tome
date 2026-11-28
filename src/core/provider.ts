import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { TomeError } from './errors.ts';
import { finding, type Finding } from './findings.ts';
import { validateProvider } from './schema.ts';
import { PROVIDERS } from './secrets.ts';

// 模型資料（ADR-0099、ADR-0103）。這不是預設模型，只是 TOME 知道怎麼呼叫的模型清單。

export const PROVIDER_SCHEMA = 'tome-provider/1';
/** 查證滿這麼多天就警告（ADR-0099 第 20 項）。 */
const PRICES_GO_STALE_DAYS = 60;
const DAY_MS = 86_400_000;

export type RequestMode = 'batch' | 'realtime';

export interface Price {
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cache_write_5m: number;
  readonly cache_write_1h: number;
  readonly batch_input: number;
  readonly batch_output: number;
}

export interface ProviderModel {
  readonly id: string;
  readonly effective: string;
  readonly price: Price;
  readonly long_prompt?: { readonly over_tokens: number; readonly price: Price };
  /** 供應商對這個模型要求的保留天數，批次與即時都適用（ADR-0145）。 */
  readonly retention_days?: number;
  readonly thinking: {
    /** `adaptive` 只在評測時於記憶體裡換上（ADR-0139），供應商檔與 schema 不收。 */
    readonly mode: 'none' | 'between_tools' | 'disabled' | 'adaptive';
    readonly effort?: 'low' | 'medium' | 'high';
    readonly output_factor?: number;
  };
  readonly fallback: { readonly server: boolean };
}

export interface Provider {
  readonly schema: typeof PROVIDER_SCHEMA;
  readonly id: string;
  /** 對外出口的白名單（ADR-0039）。 */
  readonly endpoint: string;
  readonly verified: string;
  /** 批次在供應商端的保留天數。 */
  readonly retention_days: number;
  /** 即時模式的保留天數；沒登記就不寫天數（ADR-0145）。 */
  readonly realtime_retention_days?: number;
  readonly estimate: {
    /** `user` 與 Pass 0 的提示，每個 token 的字元。 */
    readonly chars_per_token: number;
    /** 翻譯的靜態前綴，每個 token 的字元（ADR-0134）。 */
    readonly prefix_chars_per_token: number;
    /** 每個單位的標籤在輸入與輸出另外要的 token（ADR-0134）。 */
    readonly unit_input_tokens: number;
    readonly unit_output_tokens: number;
    readonly output_ratio: number;
    readonly low: number;
    readonly high: number;
    /** 翻譯重送的餘裕（ADR-0134）。 */
    readonly retry_margin: number;
    /** Pass 0 的餘裕，照舊是 0.1（ADR-0134 第 6 項）。 */
    readonly scan_retry_margin: number;
  };
  readonly models: readonly ProviderModel[];
}

export interface LoadedProvider {
  readonly profile: Provider;
  /** 內容的雜湊，進內容指紋，價格一改就要重新確認（ADR-0056）。 */
  readonly hash: string;
}

export function loadProvider(id: string): LoadedProvider {
  // src 與 dist 到 repo 根目錄的深度相同。
  const url = new URL(`../../providers/${id}.yaml`, import.meta.url);
  let text: string;
  try {
    text = readFileSync(url, 'utf8');
  } catch {
    throw new TomeError('provider.unknown', { supported: PROVIDERS.join(', ') });
  }
  const checked = validateProvider(parse(text));
  if (!checked.ok) {
    throw new TomeError('config.bad_schema', { path: `providers/${id}.yaml`, expected: PROVIDER_SCHEMA });
  }
  return { profile: checked.value, hash: createHash('sha256').update(text).digest('hex') };
}

/** 不在表上的模型拒絕執行：思考參數送錯會回 400，估價也不準（ADR-0099 第 20 項）。 */
export function findModel(provider: Provider, id: string): ProviderModel {
  const model = provider.models.find((item) => item.id === id);
  if (model === undefined) {
    throw new TomeError('model.unknown', { model: id, known: provider.models.map((item) => item.id).join(', ') });
  }
  return model;
}

/** prompt 超過長度時，整個請求改用另一組價格，快取的 token 也算進長度。 */
export function priceFor(model: ProviderModel, promptTokens: number): Price {
  const { long_prompt: long } = model;
  return long !== undefined && promptTokens > long.over_tokens ? long.price : model.price;
}

export interface ThinkingParams {
  readonly thinking?: { readonly type: 'between_tools' | 'disabled' | 'adaptive' };
  readonly output_config?: { readonly effort: 'low' | 'medium' | 'high' };
}

/** 主翻譯預設關閉思考，能關的就關，不能關的用低 effort（ADR-0037、ADR-0103）。 */
export function thinkingParams({ thinking }: ProviderModel): ThinkingParams {
  if (thinking.mode !== 'none') return { thinking: { type: thinking.mode } };
  return thinking.effort === undefined ? {} : { output_config: { effort: thinking.effort } };
}

/**
 * 資料在供應商端最長保留的天數：模式登記的天數與每個模型要求的天數取最大的。即時模式沒登記、
 * 模型也沒要求時是 null，只說以供應商的政策為準（ADR-0145）。
 */
export function retentionDays(provider: Provider, mode: RequestMode, models: readonly ProviderModel[]): number | null {
  const own = mode === 'batch' ? provider.retention_days : provider.realtime_retention_days;
  const days = [own, ...models.map((model) => model.retention_days)].filter((day) => day !== undefined);
  return days.length === 0 ? null : Math.max(...days);
}

export function priceFinding(provider: Provider, today: Date): Finding {
  const { id, verified } = provider;
  const days = Math.floor((today.getTime() - Date.parse(verified)) / DAY_MS);
  return days >= PRICES_GO_STALE_DAYS
    ? finding('prices.stale', 'warn', { provider: id, verified, days: String(days) })
    : finding('prices.ok', 'info', { provider: id, verified });
}

/** 小數位數跟著金額走：便宜的模型一本書可能不到一美元。 */
export function usd(amount: number): string {
  return amount.toFixed(amount >= 0.01 || amount === 0 ? 2 : 6);
}

type ListedPrice = Pick<Price, 'input' | 'output' | 'batch_input' | 'batch_output'>;

interface ListedModel {
  readonly id: string;
  readonly effective: string;
  readonly price: ListedPrice;
  readonly long_prompt?: { readonly over_tokens: number; readonly price: ListedPrice };
  readonly retention_days?: number;
}

export interface ListedProvider {
  readonly id: string;
  readonly endpoint: string;
  readonly verified: string;
  readonly retention_days: number;
  readonly realtime_retention_days: number | null;
  readonly models: readonly ListedModel[];
}

export interface ProviderListing {
  readonly data: { readonly providers: readonly ListedProvider[] };
  readonly findings: readonly Finding[];
}

function listedPrice({ input, output, batch_input, batch_output }: Price): ListedPrice {
  return { input, output, batch_input, batch_output };
}

/** 快取 M2 沒開，思考倍數沒量過，伺服器端回退 TOME 不用，都不列（ADR-0106 第 4 項）。 */
function listedModel({ id, effective, price, long_prompt: long, retention_days: retention }: ProviderModel): ListedModel {
  return {
    id,
    effective,
    price: listedPrice(price),
    ...(long === undefined ? {} : { long_prompt: { over_tokens: long.over_tokens, price: listedPrice(long.price) } }),
    ...(retention === undefined ? {} : { retention_days: retention }),
  };
}

function listedProvider(provider: Provider): ListedProvider {
  const { id, endpoint, verified, retention_days, realtime_retention_days: realtime, models } = provider;
  return { id, endpoint, verified, retention_days, realtime_retention_days: realtime ?? null, models: models.map(listedModel) };
}

/** 保留天數另成一行，即時模式沒登記時換一句（ADR-0145）。 */
export function retentionListing({ id, retention_days, realtime_retention_days: realtime }: Provider): Finding {
  const batch = String(retention_days);
  return realtime === undefined
    ? finding('provider.retention_batch_only', 'info', { id, batch })
    : finding('provider.retention', 'info', { id, batch, realtime: String(realtime) });
}

function priceParams({ input, output, batch_input, batch_output }: ListedPrice): Record<string, string> {
  return {
    input: usd(input),
    output: usd(output),
    batch_input: usd(batch_input),
    batch_output: usd(batch_output),
  };
}

function modelFindings({ id, price, long_prompt: long, retention_days: retention }: ListedModel): Finding[] {
  return [
    finding('provider.model', 'info', { model: id, ...priceParams(price) }),
    ...(long === undefined
      ? []
      : [
          finding('provider.long_prompt', 'info', {
            model: id,
            over: String(long.over_tokens),
            ...priceParams(long.price),
          }),
        ]),
    ...(retention === undefined ? [] : [finding('provider.model_retention', 'info', { model: id, retention: String(retention) })]),
  ];
}

/** `tome provider list`。只讀隨程式發送的資料，不連網，不碰金鑰，也不需要工作區（ADR-0106）。 */
export function listProviders(today: Date = new Date()): ProviderListing {
  const profiles = PROVIDERS.map((id) => loadProvider(id).profile);
  const providers = profiles.map(listedProvider);
  const findings = profiles.flatMap((profile) => {
    const { id, endpoint, models } = profile;
    return [
      finding('provider.listed', 'info', { id, endpoint }),
      retentionListing(profile),
      ...models.map(listedModel).flatMap(modelFindings),
      priceFinding(profile, today),
    ];
  });
  return { data: { providers }, findings };
}
