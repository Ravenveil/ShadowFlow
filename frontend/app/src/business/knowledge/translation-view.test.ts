import { describe, expect, it } from 'vitest';
import type { PackSource, TranslationManuscript } from '@/shared/data/http/generic';
import {
  UNCLASSIFIED,
  buildFolderTree,
  filterSourcesByFolder,
  flattenFolders,
  isPdfSource,
  manuscriptPairCount,
  sourceFolder,
  sourceKey,
} from './translation-view';

const sources: PackSource[] = [
  { source_id: 'a', filename: 'a.pdf', extension: '.pdf', metadata: { source_path: 'papers/deep/a.pdf' } },
  { source_id: 'b', filename: 'b.pdf', extension: '.pdf', metadata: { source_path: 'papers/deep/b.pdf' } },
  { source_id: 'c', filename: 'c.pdf', extension: '.pdf', metadata: { source_path: 'notes/c.pdf' } },
  { source_id: 'd', filename: 'd.txt', extension: '.txt' },
];

describe('knowledge folder tree', () => {
  it('uses the relative path recorded by folder ingest', () => {
    expect(sourceFolder(sources[0])).toBe('papers/deep');
    expect(sourceFolder(sources[3])).toBe(UNCLASSIFIED);
    expect(isPdfSource(sources[0])).toBe(true);
    expect(isPdfSource(sources[3])).toBe(false);
    expect(sourceKey(sources[0])).toBe('a');
  });

  it('builds nested folder nodes and selects a whole subtree', () => {
    const tree = buildFolderTree(sources);
    const paths = flattenFolders(tree).map((node) => node.path);
    expect(paths).toContain('papers');
    expect(paths).toContain('papers/deep');
    expect(paths).toContain('notes');
    expect(paths).toContain(UNCLASSIFIED);
    expect(filterSourcesByFolder(sources, 'papers')).toHaveLength(2);
    expect(filterSourcesByFolder(sources, 'papers/deep')).toHaveLength(2);
    expect(filterSourcesByFolder(sources, null)).toHaveLength(4);
  });
});

describe('manuscript mapping', () => {
  it('counts pairs across sections', () => {
    const manuscript = {
      sections: [
        { headingPath: ['1 Intro'], pairs: [{ id: 'p1' }, { id: 'p2' }] },
        { headingPath: ['2 Method'], pairs: [{ id: 'p3' }] },
      ],
    } as unknown as TranslationManuscript;
    expect(manuscriptPairCount(manuscript)).toBe(3);
  });
});
