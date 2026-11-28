import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILD_ONLY_ALLOWED,
  bundledComponents,
  embeddedFonts,
  engineRule,
  judgeCrates,
  judgeEngineRule,
  judgePlatform,
  normalizeCargoLicense,
  parseCargoTree,
  provenanceCommit,
} from '../../evals/xberg/licenses.ts';
import { isAllowedLicense } from '../../tools/check-licenses.ts';

// 回合 055 授權審查工具的測試（ADR-0144）。cargo tree 的輸出與套件都是合成的。

const dirs: string[] = [];
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tome-xberg-licenses-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('parseCargoTree', () => {
  it('keeps one entry per crate and reads a missing license as none', () => {
    const text = [
      'xberg-node v1.5.4 (/tmp/xberg/crates/xberg-node)|MIT',
      'serde v1.0.228|MIT OR Apache-2.0',
      'serde v1.0.228|MIT OR Apache-2.0 (*)',
      'icu_normalizer v2.1.1|Unicode-3.0',
      'ring v0.17.14|',
      '',
    ].join('\n');
    expect(parseCargoTree(text)).toEqual([
      { name: 'xberg-node', version: '1.5.4', license: 'MIT' },
      { name: 'serde', version: '1.0.228', license: 'MIT OR Apache-2.0' },
      { name: 'icu_normalizer', version: '2.1.1', license: 'Unicode-3.0' },
      { name: 'ring', version: '0.17.14' },
    ]);
  });

  it('refuses a line it does not understand', () => {
    expect(() => parseCargoTree('not a cargo tree line')).toThrow(SyntaxError);
  });
});

describe('normalizeCargoLicense', () => {
  it('reads the old slash form as OR', () => {
    expect(normalizeCargoLicense('MIT/Apache-2.0')).toBe('MIT OR Apache-2.0');
    expect(normalizeCargoLicense('(MIT OR Apache-2.0) AND Unicode-3.0')).toBe('(MIT OR Apache-2.0) AND Unicode-3.0');
  });
});

describe('BUILD_ONLY_ALLOWED', () => {
  it('is the main whitelist of tools/check-licenses.ts plus the three dev-only licenses', () => {
    const devOnly = ['0BSD', 'BlueOak-1.0.0', 'CC-BY-4.0'];
    for (const license of BUILD_ONLY_ALLOWED) {
      expect(isAllowedLicense(license), license).toBe(!devOnly.includes(license));
    }
    expect([...BUILD_ONLY_ALLOWED].filter((license) => isAllowedLicense(license))).toHaveLength(6);
  });
});

describe('judgeCrates', () => {
  it('holds linked crates to LC-1 and build-only crates to the dev-only list', () => {
    const linked = [
      { name: 'serde', version: '1.0.228', license: 'MIT OR Apache-2.0' },
      { name: 'icu_normalizer', version: '2.1.1', license: 'Unicode-3.0' },
      { name: 'adler2', version: '2.0.1', license: '0BSD OR MIT OR Apache-2.0' },
      { name: 'zerocopy', version: '0.8.0', license: 'BSD-2-Clause OR Apache-2.0 OR MIT' },
      { name: 'ring', version: '0.17.14' },
      { name: 'old', version: '0.1.0', license: 'MIT/Apache-2.0' },
    ];
    const all = [
      ...linked,
      { name: 'cc', version: '1.2.0', license: 'MIT OR Apache-2.0' },
      { name: 'zero-build', version: '1.0.0', license: '0BSD' },
      { name: 'boost-build', version: '1.0.0', license: 'BSL-1.0' },
    ];
    const result = judgeCrates(linked, all);
    expect(result.linked).toBe(6);
    expect(result.build).toBe(3);
    expect(result.violations).toEqual([
      { name: 'icu_normalizer', version: '2.1.1', license: 'Unicode-3.0', scope: 'linked' },
      { name: 'ring', version: '0.17.14', license: '(none)', scope: 'linked' },
      { name: 'boost-build', version: '1.0.0', license: 'BSL-1.0', scope: 'build' },
    ]);
  });

  it('does not let a dev-only license through for a linked crate', () => {
    const crate = { name: 'zero', version: '1.0.0', license: '0BSD' };
    expect(judgeCrates([crate], [crate]).violations).toHaveLength(1);
  });
});

describe('engineRule', () => {
  it('takes permissive licenses outside LC-1 and refuses GPL, AGPL, non-commercial and OpenRAIL', () => {
    for (const license of ['Unicode-3.0', 'Zlib', 'BSL-1.0', 'CC0-1.0', 'Bitstream-Vera', 'MIT/Apache-2.0']) {
      expect(engineRule(license), license).toBe('pass');
    }
    for (const license of ['GPL-2.0-or-later', 'AGPL-3.0-only', 'CC-BY-NC-4.0', 'CreativeML-OpenRAIL-M']) {
      expect(engineRule(license), license).toBe('fail');
    }
  });

  it('leaves LGPL to the adoption round and unknown or unreadable licenses to a person', () => {
    expect(engineRule('LGPL-3.0-or-later')).toBe('deferred');
    expect(engineRule(undefined)).toBe('review');
    expect(engineRule('MIT AND')).toBe('review');
    expect(engineRule('BUSL-1.1')).toBe('review');
  });

  it('takes the best alternative of OR, the worst part of AND, and reads WITH as its license', () => {
    expect(engineRule('GPL-2.0-only OR MIT')).toBe('pass');
    expect(engineRule('(MIT OR Apache-2.0) AND GPL-3.0-only')).toBe('fail');
    expect(engineRule('Apache-2.0 WITH LLVM-exception')).toBe('pass');
    expect(engineRule('GPL-2.0-only WITH Classpath-exception-2.0')).toBe('fail');
    expect(engineRule('MIT AND LGPL-2.1-or-later')).toBe('deferred');
  });
});

describe('judgeEngineRule', () => {
  it('uses the licenses read by hand and sorts every item into its status', () => {
    const linked = [
      { name: 'icu_normalizer', version: '2.4.0', license: 'Unicode-3.0' },
      { name: 'model2vec-rs', version: '0.5.0' },
      { name: 'mystery', version: '1.0.0' },
    ];
    const all = [...linked, { name: 'gpl-build', version: '1.0.0', license: 'GPL-3.0-only' }];
    const bundled = [{ name: 'libheif', license: 'LGPL-3.0-or-later', evidence: 'file libheif.so.1' }];
    const result = judgeEngineRule(linked, all, bundled);
    expect(result.verdict).toBe('fail');
    expect(result.fail.map(({ name }) => name)).toEqual(['gpl-build']);
    expect(result.review.map(({ name }) => name)).toEqual(['mystery']);
    expect(result.deferred.map(({ name }) => name)).toEqual(['libheif']);
  });
});

describe('bundledComponents', () => {
  it('lists components by crate and by file, once each', () => {
    const crates = [
      { name: 'ort-sys', version: '2.0.0', license: 'MIT OR Apache-2.0' },
      { name: 'xberg-libwpd', version: '1.5.4', license: 'MIT' },
    ];
    const files = ['libonnxruntime.so.1', 'libheif.so.1', 'libde265.so.0', 'libaom.so.3', 'package.json'];
    const names = bundledComponents(crates, files).map(({ name, license }) => `${name} ${license}`);
    expect(names).toEqual([
      'ONNX Runtime MIT',
      'libwpd MPL-2.0',
      'librevenge MPL-2.0',
      'boost (header-only subset) BSL-1.0',
      'libheif LGPL-3.0-or-later',
      'libde265 LGPL-3.0-or-later',
      'libaom BSD-2-Clause',
    ]);
  });

  it('lists nothing extra for a package with only the binary and the runtime', () => {
    const files = ['onnxruntime.dll', 'onnxruntime_providers_shared.dll', 'xberg-node.win32-x64-msvc.node'];
    expect(bundledComponents([], files).map(({ name }) => name)).toEqual(['ONNX Runtime']);
  });
});

describe('embeddedFonts', () => {
  it('finds a font file stored verbatim in the binary and skips a missing one', () => {
    const assets = scratch();
    const font = Buffer.from(Array.from({ length: 5000 }, (_, index) => (index * 7) % 251));
    writeFileSync(join(assets, 'DejaVuSans.ttf'), font);
    writeFileSync(join(assets, 'NotoEmoji-Regular.ttf'), Buffer.from('not in the binary'));
    writeFileSync(join(assets, 'DroidSansFallbackFull.ttf'), Buffer.from('also absent'));
    const binary = Buffer.concat([Buffer.alloc(1000, 1), font, Buffer.alloc(1000, 2)]);
    const { found, missing } = embeddedFonts(binary, assets);
    expect(found).toEqual([{ name: 'DejaVu Sans', license: 'Bitstream-Vera', evidence: 'embedded DejaVuSans.ttf' }]);
    expect(missing).toEqual(['DejaVuSans-Bold.ttf']);
  });
});

describe('provenanceCommit', () => {
  function attestations(commit: string): unknown {
    const statement = {
      predicate: { buildDefinition: { resolvedDependencies: [{ uri: 'git+https://example.test@refs/tags/v1', digest: { gitCommit: commit } }] } },
    };
    const payload = Buffer.from(JSON.stringify(statement)).toString('base64');
    return {
      attestations: [
        { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1', bundle: {} },
        { predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload } } },
      ],
    };
  }

  it('reads the git commit of the SLSA provenance', () => {
    const commit = '91e44fc3565cd9b0c908237bdcae3e86b3916973';
    expect(provenanceCommit(attestations(commit))).toBe(commit);
  });

  it('returns nothing when there is no well-formed commit', () => {
    expect(provenanceCommit(attestations('main'))).toBeUndefined();
    expect(provenanceCommit({})).toBeUndefined();
  });
});

describe('judgePlatform', () => {
  it('fails a platform with a linked Unicode-3.0 crate and passes a clean one', () => {
    const root = scratch();
    const packageDir = join(root, 'package');
    const assets = join(root, 'assets');
    mkdirSync(packageDir);
    mkdirSync(assets);
    writeFileSync(join(packageDir, 'xberg-node.test.node'), Buffer.alloc(64, 0));
    writeFileSync(join(packageDir, 'package.json'), '{}');
    for (const file of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'NotoEmoji-Regular.ttf', 'DroidSansFallbackFull.ttf']) {
      writeFileSync(join(assets, file), Buffer.from(`font ${file}`));
    }
    const clean = 'xberg-node v1.5.4|MIT\nserde v1.0.228|MIT OR Apache-2.0\n';
    writeFileSync(join(root, 'linked.txt'), clean);
    writeFileSync(join(root, 'all.txt'), `${clean}cc v1.2.0|MIT OR Apache-2.0\n`);
    const input = {
      platform: 'test',
      commit: '91e44fc3565cd9b0c908237bdcae3e86b3916973',
      linked: join(root, 'linked.txt'),
      all: join(root, 'all.txt'),
      packageDir,
      assets,
    };
    const passed = judgePlatform(input);
    expect(passed.verdict).toBe('pass');
    expect(passed.crates).toEqual({ linked: 2, build: 1 });

    writeFileSync(join(root, 'linked.txt'), `${clean}icu_normalizer v2.1.1|Unicode-3.0\n`);
    writeFileSync(join(root, 'all.txt'), `${clean}icu_normalizer v2.1.1|Unicode-3.0\n`);
    const failed = judgePlatform(input);
    expect(failed.verdict).toBe('fail');
    expect(failed.violations.map(({ name }) => name)).toEqual(['icu_normalizer']);
    // Unicode-3.0 不在 LC-1 的白名單，但引擎規則收（ADR-0144 第 12 項）。
    expect(failed.engine_rule.verdict).toBe('pass');
  });
});
