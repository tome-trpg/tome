import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  findModel,
  listProviders,
  loadProvider,
  priceFinding,
  priceFor,
  retentionDays,
  retentionListing,
  thinkingParams,
  type Provider,
} from '../../src/core/provider.ts';
import { validateProvider } from '../../src/core/schema.ts';

const { profile, hash } = loadProvider('anthropic');

function model(id: string) {
  return findModel(profile, id);
}

describe('providers/anthropic.yaml', () => {
  it('fits tome-provider/1', () => {
    expect(validateProvider(parse(readFileSync('providers/anthropic.yaml', 'utf8'))).ok).toBe(true);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['claude-opus-5-5', 4, 20, 0.2, 2, 10],
    ['claude-sonnet-5-5', 2, 10, 0.1, 1, 5],
    ['claude-haiku-5-5', 0.1, 0.5, 0.01, 0.05, 0.25],
    ['claude-fable-5-1', 10, 50, 0.25, 5, 25],
    // 2026-11-14 讀官方的價目頁：批次價列在批次的表裡，快取命中是 0.025 倍（ADR-0139）。
    ['claude-fable-5-2', 8, 40, 0.2, 4, 20],
    // 2026-12-22 讀官方的價目頁：分別跟 Opus 5.5、Sonnet 5.5 同價（ADR-0151）。
    ['claude-opus-5-6', 4, 20, 0.2, 2, 10],
    ['claude-sonnet-5-6', 2, 10, 0.1, 1, 5],
  ])('has the prices of the official page for %s', (id, input, output, read, batchIn, batchOut) => {
    expect(model(id).price).toMatchObject({
      input,
      output,
      cache_read: read,
      batch_input: batchIn,
      batch_output: batchOut,
    });
  });

  it('refuses extra fields, so a typo cannot slip through', () => {
    const value = parse(readFileSync('providers/anthropic.yaml', 'utf8')) as Record<string, unknown>;
    expect(validateProvider({ ...value, api_key: 'x' }).ok).toBe(false);
  });

  // 2026-12-22 重新查證，原有模型的價格都沒變（ADR-0151）。
  it('was checked against the official page on 2026-12-22', () => {
    expect(profile.verified).toBe('2026-12-22');
  });

  // API 資料保留頁、批次頁與隱私中心，2026-12-22（ADR-0151）。Covered Models 才有天數，Sonnet 5.6 不是。
  it('keeps a batch 29 days and a real-time request up to 30, and the Covered Models 30 days in either mode', () => {
    expect(profile.retention_days).toBe(29);
    expect(profile.realtime_retention_days).toBe(30);
    const required = profile.models.filter((item) => item.retention_days !== undefined);
    expect(required.map(({ id, retention_days }) => [id, retention_days])).toEqual([
      ['claude-fable-5-1', 30],
      ['claude-fable-5-2', 30],
      ['claude-opus-5-6', 30],
    ]);
  });
});

describe('the retention fields of tome-provider/1 (ADR-0145)', () => {
  const value = parse(readFileSync('providers/anthropic.yaml', 'utf8')) as Record<string, unknown> & {
    models: Record<string, unknown>[];
  };

  it('leaves both fields out without complaint', () => {
    const { realtime_retention_days: _gone, ...rest } = value;
    const models = value.models.map(({ retention_days: _none, ...model }) => model);
    expect(validateProvider({ ...rest, models }).ok).toBe(true);
  });

  it.each([-1, 1.5, '30'])('refuses %j days for real-time mode', (bad) => {
    expect(validateProvider({ ...value, realtime_retention_days: bad }).ok).toBe(false);
  });

  it.each([-1, 1.5, '30'])('refuses %j days on a model', (bad) => {
    const [first, ...others] = value.models;
    expect(validateProvider({ ...value, models: [{ ...first, retention_days: bad }, ...others] }).ok).toBe(false);
  });

  it('takes zero days', () => {
    const [first, ...others] = value.models;
    const models = [{ ...first, retention_days: 0 }, ...others];
    expect(validateProvider({ ...value, realtime_retention_days: 0, models }).ok).toBe(true);
  });
});

describe('retentionDays (ADR-0145)', () => {
  const { realtime_retention_days: _gone, ...unregistered } = profile;
  const bare: Provider = unregistered;

  it('gives the days of the mode for a model that requires none', () => {
    expect(retentionDays(profile, 'batch', [model('claude-sonnet-5-5')])).toBe(29);
    expect(retentionDays(profile, 'realtime', [model('claude-sonnet-5-5')])).toBe(30);
  });

  it('takes the longer of the mode and what the model requires', () => {
    const long = { ...model('claude-sonnet-5-5'), retention_days: 45 };
    expect(retentionDays(profile, 'batch', [model('claude-fable-5-2')])).toBe(30);
    expect(retentionDays(profile, 'realtime', [long])).toBe(45);
    expect(retentionDays(profile, 'batch', [{ ...model('claude-sonnet-5-5'), retention_days: 7 }])).toBe(29);
  });

  it('takes the longest of every model the text may go to', () => {
    expect(retentionDays(profile, 'batch', [model('claude-sonnet-5-5'), model('claude-fable-5-1')])).toBe(30);
    expect(retentionDays(profile, 'batch', [model('claude-fable-5-1'), model('claude-sonnet-5-5')])).toBe(30);
  });

  it('keeps a batch of Opus 5.6 30 days, and one of Sonnet 5.6 29 (ADR-0151)', () => {
    expect(retentionDays(profile, 'batch', [model('claude-opus-5-6')])).toBe(30);
    expect(retentionDays(profile, 'batch', [model('claude-sonnet-5-6')])).toBe(29);
    expect(retentionDays(profile, 'batch', [model('claude-sonnet-5-6'), model('claude-opus-5-6')])).toBe(30);
  });

  it('has no number for real-time mode when neither the provider nor the model gives one', () => {
    expect(retentionDays(bare, 'realtime', [model('claude-sonnet-5-5')])).toBeNull();
    expect(retentionDays(bare, 'realtime', [model('claude-fable-5-2')])).toBe(30);
    expect(retentionDays(bare, 'batch', [model('claude-sonnet-5-5')])).toBe(29);
  });

  it('lists retention_days only on the models that require some', () => {
    const [listed] = listProviders(new Date('2026-11-29T00:00:00Z')).data.providers;
    const byId = new Map((listed?.models ?? []).map((item) => [item.id, item]));
    expect(byId.get('claude-fable-5-2')?.retention_days).toBe(30);
    expect(Object.keys(byId.get('claude-sonnet-5-5') ?? {})).not.toContain('retention_days');
    expect(Object.keys(byId.get('claude-haiku-5-5') ?? {})).not.toContain('retention_days');
  });

  it('lists the batch days alone when real-time mode has none', () => {
    expect(retentionListing(bare)).toEqual({
      code: 'provider.retention_batch_only',
      level: 'info',
      params: { id: 'anthropic', batch: '29' },
    });
    expect(retentionListing(profile)).toEqual({
      code: 'provider.retention',
      level: 'info',
      params: { id: 'anthropic', batch: '29', realtime: '30' },
    });
  });
});

// 每個單位的標籤與靜態前綴的比例（ADR-0134）。
describe('the estimate of tome-provider/1', () => {
  const value = parse(readFileSync('providers/anthropic.yaml', 'utf8')) as { estimate: Record<string, unknown> };

  function withEstimate(estimate: Record<string, unknown>): boolean {
    return validateProvider({ ...value, estimate }).ok;
  }

  it.each(['prefix_chars_per_token', 'unit_input_tokens', 'unit_output_tokens'])('needs %s', (key) => {
    const { [key]: _gone, ...rest } = value.estimate;
    expect(withEstimate(rest)).toBe(false);
  });

  it('refuses a typo in the estimate', () => {
    expect(withEstimate({ ...value.estimate, unit_output_token: 12 })).toBe(false);
  });

  it.each([
    ['prefix_chars_per_token', 0],
    ['unit_input_tokens', -1],
    ['unit_output_tokens', -1],
  ])('refuses %s of %d', (key, bad) => {
    expect(withEstimate({ ...value.estimate, [key]: bad })).toBe(false);
  });

  it('takes no tags at all', () => {
    expect(withEstimate({ ...value.estimate, unit_input_tokens: 0, unit_output_tokens: 0 })).toBe(true);
  });
});

describe('finding a model', () => {
  it('refuses a model that is not on the list, and says which are (ADR-0099 item 20)', () => {
    expect(() => findModel(profile, 'claude-nonexistent')).toThrow(
      expect.objectContaining({ code: 'model.unknown' }),
    );
  });

  it('reports an unknown provider, and names the ones it supports', () => {
    expect(() => loadProvider('nobody')).toThrow(
      expect.objectContaining({ code: 'provider.unknown', params: { supported: 'anthropic' } }),
    );
  });
});

describe('priceFor', () => {
  it('uses the normal price for most prompts', () => {
    expect(priceFor(model('claude-haiku-5-5'), 100_000).input).toBe(0.1);
  });

  it('moves the whole request to the long prompt price over the limit', () => {
    expect(priceFor(model('claude-haiku-5-5'), 100_001).input).toBe(0.5);
  });

  it('has one price for models with no such tier', () => {
    expect(priceFor(model('claude-opus-5-5'), 900_000).input).toBe(4);
    expect(priceFor(model('claude-fable-5-2'), 900_000).input).toBe(8);
    expect(priceFor(model('claude-opus-5-6'), 900_000).input).toBe(4);
    expect(priceFor(model('claude-sonnet-5-6'), 900_000).input).toBe(2);
  });

  it.each([
    ['claude-fable-5-2', 10, 16],
    ['claude-opus-5-6', 5, 8],
    ['claude-sonnet-5-6', 2.5, 4],
  ])('writes the cache writes of %s from the official table', (id, fiveMinutes, oneHour) => {
    expect(model(id).price).toMatchObject({ cache_write_5m: fiveMinutes, cache_write_1h: oneHour });
  });

  // 假的供應商照這份檔案回答，抓不到這兩欄寫錯，所以在這裡寫死（ADR-0151）。
  it.each(['claude-opus-5-6', 'claude-sonnet-5-6'])('records the start date and server fallback of %s', (id) => {
    expect(model(id).effective).toBe('2026-12-22');
    expect(model(id).fallback?.server).toBe(true);
  });
});

describe('thinkingParams (ADR-0037)', () => {
  it('lowers effort on a model that cannot turn thinking off', () => {
    expect(thinkingParams(model('claude-opus-5-5'))).toEqual({ output_config: { effort: 'low' } });
    expect(thinkingParams(model('claude-fable-5-1'))).toEqual({ output_config: { effort: 'low' } });
    expect(thinkingParams(model('claude-fable-5-2'))).toEqual({ output_config: { effort: 'low' } });
    expect(thinkingParams(model('claude-opus-5-6'))).toEqual({ output_config: { effort: 'low' } });
    expect(thinkingParams(model('claude-sonnet-5-6'))).toEqual({ output_config: { effort: 'low' } });
  });

  // 1.5 是提案，沒有在這兩個模型上量過（ADR-0103 第 5 項、ADR-0151 第 4 項）。
  it.each(['claude-opus-5-6', 'claude-sonnet-5-6'])('counts half as much output again for the thinking of %s', (id) => {
    expect(model(id).thinking.output_factor).toBe(1.5);
  });

  it('turns it off the way each model wants, and leaves effort alone', () => {
    expect(thinkingParams(model('claude-sonnet-5-5'))).toEqual({ thinking: { type: 'between_tools' } });
    expect(thinkingParams(model('claude-haiku-5-5'))).toEqual({ thinking: { type: 'disabled' } });
  });
});

describe('priceFinding (ADR-0099 item 20)', () => {
  const sample: Provider = { ...profile, verified: '2026-11-02' };

  it('reports when the prices were checked', () => {
    expect(priceFinding(sample, new Date('2026-11-02T12:00:00Z'))).toEqual({
      code: 'prices.ok',
      level: 'info',
      params: { provider: 'anthropic', verified: '2026-11-02' },
    });
  });

  it('stays quiet up to 59 days', () => {
    expect(priceFinding(sample, new Date('2026-12-31T00:00:00Z')).code).toBe('prices.ok');
  });

  it('warns from 60 days, without failing', () => {
    expect(priceFinding(sample, new Date('2027-01-01T00:00:00Z'))).toEqual({
      code: 'prices.stale',
      level: 'warn',
      params: { provider: 'anthropic', verified: '2026-11-02', days: '60' },
    });
  });
});
