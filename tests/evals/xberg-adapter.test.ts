import { describe, expect, it } from 'vitest';
import { blocksFromNodes, estimateBox, type XbergNode } from '../../evals/xberg/main.ts';
import { validateIr } from '../../src/core/schema.ts';

// 回合 055 的 Xberg 轉接器（ADR-0144 第 5 項）：Xberg 文件結構的節點怎麼變成 tome-ir/1 的 source 頁。
// 節點是合成的，不載入 Xberg。

const manifest = { source_lang: 'en', config_hash: 'a'.repeat(64), pages: [0, 1] };
const sizes = new Map([
  [0, { width: 612, height: 792 }],
  [1, { width: 612, height: 792 }],
]);

const nodes: XbergNode[] = [
  { content: { node_type: 'group' }, page: 1 },
  { content: { node_type: 'heading', text: 'Chapter One' }, contentLayer: 'body', page: 1, bbox: { x0: 54, y0: 739, x1: 263, y1: 757 } },
  { content: { node_type: 'paragraph', text: 'Body text.' }, contentLayer: 'body', page: 1, bbox: { x0: 54, y0: 600, x1: 553, y1: 700 } },
  { content: { node_type: 'paragraph', text: 'Licensed to someone' }, contentLayer: 'footer', page: 1, bbox: { x0: 54, y0: 27, x1: 188, y1: 34 } },
  { content: { node_type: 'page_break' } },
  { content: { node_type: 'paragraph', text: 'Body text.' }, page: 2 },
  {
    content: {
      node_type: 'table',
      grid: {
        rows: 2,
        cols: 2,
        cells: [
          { content: 'A', row: 0, col: 0, rowSpan: 1, colSpan: 2, isHeader: true },
          { content: 'b', row: 1, col: 0, rowSpan: 1, colSpan: 1, isHeader: false },
          { content: 'c', row: 1, col: 1, rowSpan: 1, colSpan: 1, isHeader: false },
        ],
      },
    },
    page: 2,
    pageEnd: 3,
    bbox: { x0: 54, y0: 84, x1: 558, y1: 172 },
  },
  { content: { node_type: 'image', description: '' }, page: 2, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } },
  { content: { node_type: 'paragraph', text: 'Not asked for' }, page: 3 },
];

describe('blocksFromNodes', () => {
  const { blocks, crossPage } = blocksFromNodes(nodes, sizes, manifest, '1.5.4');

  it('keeps one block per node with text, on the page Xberg gave it', () => {
    expect([...blocks.keys()]).toEqual([0, 1]);
    expect(blocks.get(0)?.map(({ role, text }) => [role, text])).toEqual([
      ['heading', 'Chapter One'],
      ['paragraph', 'Body text.'],
      ['furniture', 'Licensed to someone'],
    ]);
    expect(blocks.get(1)?.map(({ role }) => role)).toEqual(['paragraph', 'table']);
  });

  it('keeps PDF points, and puts a node without a box right above the next one', () => {
    expect(blocks.get(0)?.[0]?.spans).toEqual([{ page: 0, bbox: [54, 739, 263, 757] }]);
    expect(blocks.get(1)?.[0]?.spans).toEqual([{ page: 1, bbox: [54, 172, 558, 186] }]);
  });

  it('takes a box from the parent group, and uses the whole page only when nothing on the page has one', () => {
    const grouped: XbergNode[] = [
      { content: { node_type: 'group' }, page: 1, bbox: { x0: 36, y0: 700, x1: 300, y1: 716 } },
      { content: { node_type: 'heading', text: 'Grouped' }, page: 1, parent: 0 },
      { content: { node_type: 'heading', text: 'Alone' }, page: 2 },
    ];
    const result = blocksFromNodes(grouped, sizes, manifest, '1.5.4');
    expect(result.blocks.get(0)?.[0]?.spans[0]?.bbox).toEqual([36, 700, 300, 716]);
    expect(result.blocks.get(1)?.[0]?.spans[0]?.bbox).toEqual([0, 0, 612, 792]);
    expect([result.estimated, result.boxless]).toEqual([0, 1]);
  });

  it('turns a grid into cells with spans and headers, and counts a node that runs onto the next page', () => {
    const table = blocks.get(1)?.[1];
    expect(table?.table).toEqual({
      rows: 2,
      cols: 2,
      cells: [
        { row: 0, col: 0, text: 'A', col_span: 2, header: true },
        { row: 1, col: 0, text: 'b' },
        { row: 1, col: 1, text: 'c' },
      ],
    });
    expect(table?.text).toBe('A\nb\nc');
    expect(crossPage).toBe(1);
  });

  it('writes pages that pass tome-ir/1', () => {
    for (const [page, list] of blocks) {
      const checked = validateIr({ schema: 'tome-ir/1', layer: 'source', pdf_sha256: 'b'.repeat(64), page, blocks: list });
      expect(checked.ok).toBe(true);
    }
  });

  it('fits an estimated box into the gap between its neighbours', () => {
    const previous = { x0: 36, y0: 600, x1: 570, y1: 650 };
    const next = { x0: 36, y0: 500, x1: 560, y1: 580 };
    expect(estimateBox(previous, next)).toEqual({ x0: 36, y0: 580, x1: 560, y1: 600 });
    expect(estimateBox(undefined, next)).toEqual({ x0: 36, y0: 580, x1: 560, y1: 594 });
    expect(estimateBox(previous, undefined)).toEqual({ x0: 36, y0: 586, x1: 570, y1: 600 });
    expect(estimateBox(undefined, undefined)).toBeUndefined();
  });

  it('gives repeated text on a page its own id', () => {
    const twice: XbergNode[] = [
      { content: { node_type: 'paragraph', text: 'Same' }, page: 1 },
      { content: { node_type: 'paragraph', text: 'Same' }, page: 1 },
    ];
    const ids = blocksFromNodes(twice, sizes, manifest, '1.5.4').blocks.get(0)?.map(({ id }) => id) ?? [];
    expect(ids[1]).toBe(`${ids[0] ?? ''}-1`);
  });
});
