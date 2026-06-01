import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import CodeGraph from '../src/index';

describe('Indexed text search', () => {
  let testDir: string;
  let cg: CodeGraph | null = null;

  beforeEach(() => {
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codegraph-text-search-'));
  });

  afterEach(() => {
    cg?.destroy();
    cg = null;
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  it('finds exact strings in source, scripts, and Markdown without raw grep output', async () => {
    fs.mkdirSync(path.join(testDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(testDir, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(testDir, 'docs'), { recursive: true });

    fs.writeFileSync(
      path.join(testDir, 'src', 'feature.ts'),
      [
        'export function featureFlag(): string {',
        "  return 'FEATURE_FLAG_PREPARATION_ONLY';",
        '}',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(testDir, 'scripts', 'start.ps1'),
      [
        'param(',
        '  [switch]$PreparationOnly',
        ')',
        'Write-Host "starting"',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(testDir, 'docs', 'runbook.md'),
      [
        '# Runbook',
        '',
        'Use `-PreparationOnly` before running the runtime proof.',
      ].join('\n')
    );

    cg = await CodeGraph.init(testDir);
    await cg.indexAll();

    const flagResults = cg.searchText('FEATURE_FLAG_PREPARATION_ONLY', { limit: 5 });
    expect(flagResults[0]?.filePath).toBe('src/feature.ts');
    expect(flagResults[0]?.snippet).toContain('FEATURE_FLAG_PREPARATION_ONLY');

    const scriptResults = cg.searchText('PreparationOnly', {
      limit: 5,
      languages: ['powershell'],
    });
    expect(scriptResults.some((result) => result.filePath === 'scripts/start.ps1')).toBe(true);
    expect(cg.searchText('preparationonly', {
      limit: 5,
      languages: ['powershell'],
      caseSensitive: true,
    })).toHaveLength(0);

    const docResults = cg.searchText('runtime proof', {
      limit: 5,
      languages: ['markdown'],
    });
    expect(docResults[0]?.filePath).toBe('docs/runbook.md');
    expect(docResults[0]?.snippet).toContain('runtime proof');
  });

  it('refreshes text chunks on sync', async () => {
    fs.mkdirSync(path.join(testDir, 'src'), { recursive: true });
    const filePath = path.join(testDir, 'src', 'settings.ts');
    fs.writeFileSync(filePath, "export const mode = 'OLD_RUNTIME_FLAG';\n");

    cg = await CodeGraph.init(testDir);
    await cg.indexAll();

    expect(cg.searchText('OLD_RUNTIME_FLAG', { limit: 5 })).toHaveLength(1);

    fs.writeFileSync(filePath, "export const mode = 'NEW_RUNTIME_FLAG';\n");
    await cg.sync();

    expect(cg.searchText('OLD_RUNTIME_FLAG', { limit: 5 })).toHaveLength(0);
    const updated = cg.searchText('NEW_RUNTIME_FLAG', { limit: 5 });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.snippet).toContain('NEW_RUNTIME_FLAG');
  });
});
