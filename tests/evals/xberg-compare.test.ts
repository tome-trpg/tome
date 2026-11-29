import { describe, expect, it } from 'vitest';
import { compareDocuments, iou, kendallTau, matchBlocks } from '../../evals/xberg/compare.ts';
import { layoutModel, modelsFor } from '../../evals/xberg/main.ts';
import type { DocumentBlock, IrDocument } from '../../src/core/ir.ts';

// 回合 055 的比較工具與轉接器的模型選擇（ADR-0144 第 6、8 項）。文件都是合成的。

function block(
  hash: string,
  page: number,
  role: DocumentBlock['role'] = 'paragraph',
  extra: Partial<DocumentBlock> = {},
): DocumentBlock {
  return {
    id: `p${String(page).padStart(4, '0')}-${hash}`,
    content_hash: hash.padEnd(64, '0'),
    role,
    flow: 'main',
    spans: [{ page, bbox: [0, 0, 100, 100] }],
    text: hash,
    raw: hash,
    lang: 'en',
    writing_mode: 'horizontal-tb',
    provenance: { engine: 'test', version: '1', config_hash: '0'.repeat(64) },
    ...extra,
  };
}

function document(blocks: DocumentBlock[], failed: number[] = []): IrDocument {
  return {
    schema: 'tome-ir/1',
    layer: 'document',
    pdf_sha256: 'a'.repeat(64),
    pages: [0, 1].map((page) =>
      failed.includes(page)
        ? { page, status: 'failed', reason: 'characters_missing', missing: 40, total: 1000 }
        : { page, status: 'ok', missing: 0, total: 1000 },
    ),
    page_map: [],
    sections: [],
    blocks,
  };
}

describe('matchBlocks and kendallTau', () => {
  it('pairs identical text once per occurrence, in reading order', () => {
    const base = [block('a', 0), block('b', 0), block('a', 0)];
    const other = [block('a', 0), block('c', 0)];
    expect(matchBlocks(base, other)).toEqual([{ base: 0, other: 0 }]);
  });

  it('gives 1 for the same order, -1 for the reverse and nothing for a single pair', () => {
    expect(kendallTau([{ base: 0, other: 0 }, { base: 1, other: 1 }, { base: 2, other: 2 }])).toBe(1);
    expect(kendallTau([{ base: 0, other: 2 }, { base: 1, other: 1 }, { base: 2, other: 0 }])).toBe(-1);
    expect(kendallTau([{ base: 0, other: 0 }])).toBeNull();
  });

  it('measures how much two boxes overlap', () => {
    expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBe(1);
    expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(1 / 3);
    expect(iou([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0);
  });
});

describe('compareDocuments', () => {
  const table = (cells: string[]) => ({
    rows: 1,
    cols: cells.length,
    cells: cells.map((text, col) => ({ row: 0, col, text })),
  });
  const base = document([
    block('h1', 0, 'heading'),
    block('p1', 0),
    block('p2', 0),
    block('p3', 0),
    block('t1', 1, 'table', { table: table(['x', 'y']) }),
  ]);
  const other = document(
    [
      block('h1', 0, 'paragraph'),
      block('p2', 0),
      block('p1', 0),
      block('p3', 0),
      block('t9', 1, 'table', { table: table(['x', 'z']) }),
      block('extra', 1),
    ],
    [1],
  );
  const result = compareDocuments(base, other);

  it('counts pages, matched blocks and role agreement', () => {
    expect(result.pages.base).toMatchObject({ ok: 2, failed: 0 });
    expect(result.pages.other).toMatchObject({ ok: 1, failed: 1, failed_pages: [{ page: 1, missing: 40, total: 1000 }] });
    expect(result.blocks).toEqual({ base: 5, other: 6, matched: 4, base_matched_share: 0.8, other_matched_share: 4 / 6 });
    expect(result.roles.agreement).toBe(0.75);
    expect(result.roles.confusion).toEqual({ 'heading -> paragraph': 1, 'paragraph -> paragraph': 3 });
  });

  it('measures reading order only on pages both engines passed', () => {
    expect(result.order.pages).toBe(1);
    expect(result.order.median_tau).toBeCloseTo(4 / 6);
    expect(result.order.identical_share).toBe(0);
  });

  it('matches tables by page and overlap, then compares shape and cells', () => {
    expect(result.tables).toEqual({ base: 1, other: 1, matched: 1, same_shape: 1, cell_agreement: 0.5 });
  });
});

describe('layoutModel', () => {
  it('uses RT-DETR unless the evaluation asks for PP-DocLayoutV3', () => {
    expect(layoutModel({})).toBe('rt_detr');
    expect(layoutModel({ TOME_XBERG_LAYOUT: 'pp_doc_layout_v_3' })).toBe('pp_doc_layout_v_3');
    expect(modelsFor('rt_detr').map(({ type }) => type)).toEqual(['rtdetr', 'tatr']);
    expect(modelsFor('pp_doc_layout_v_3').map(({ type }) => type)).toEqual(['pp_doclayout_v3', 'tatr']);
  });
});
