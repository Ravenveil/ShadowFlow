/**
 * translation-view.ts — 知识库二级文件夹树与稿件展示的纯映射规则。
 * 只做数据形状转换，不碰 DOM、不发请求。
 */
import type { PackSource, TranslationManuscript } from '@/shared/data/http/generic';
import { KNOWLEDGE } from '@/shared/content/views';

export interface FolderNode {
  path: string;
  name: string;
  children: FolderNode[];
  sources: PackSource[];
}

export const UNCLASSIFIED = '';

export function sourceKey(source: PackSource): string {
  return source.source_id ?? source.filename ?? source.source_name ?? '';
}

/** 后端在文件夹导入时写入 metadata.source_path，上传文件落在未分类。 */
export function sourceFolder(source: PackSource): string {
  const raw = source.metadata?.source_path;
  if (typeof raw !== 'string' || !raw.trim()) return UNCLASSIFIED;
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = normalized.split('/');
  parts.pop();
  return parts.join('/');
}

export function buildFolderTree(sources: ReadonlyArray<PackSource>): FolderNode[] {
  const roots: FolderNode[] = [];
  const byPath = new Map<string, FolderNode>();

  const ensure = (folderPath: string): FolderNode => {
    const existing = byPath.get(folderPath);
    if (existing) return existing;
    const parts = folderPath ? folderPath.split('/') : [];
    const name = parts.length ? parts[parts.length - 1] : KNOWLEDGE.folderUnclassified;
    const node: FolderNode = { path: folderPath, name, children: [], sources: [] };
    byPath.set(folderPath, node);
    if (parts.length > 0) {
      const parent = ensure(parts.slice(0, -1).join('/'));
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    return node;
  };

  for (const source of sources) {
    ensure(sourceFolder(source)).sources.push(source);
  }
  const sort = (nodes: FolderNode[]): void => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    nodes.forEach((node) => sort(node.children));
  };
  sort(roots);
  return roots;
}

export function filterSourcesByFolder(
  sources: ReadonlyArray<PackSource>,
  folder: string | null,
): PackSource[] {
  if (folder === null) return [...sources];
  if (folder === UNCLASSIFIED) return sources.filter((source) => sourceFolder(source) === UNCLASSIFIED);
  return sources.filter((source) => {
    const path = sourceFolder(source);
    return path === folder || path.startsWith(`${folder}/`);
  });
}

export function isPdfSource(source: PackSource): boolean {
  const ext = (source.extension ?? '').toLowerCase();
  if (ext) return ext === '.pdf';
  return /\.(pdf)$/i.test(source.filename ?? source.source_name ?? '');
}

export function manuscriptPairCount(manuscript: TranslationManuscript): number {
  return manuscript.sections.reduce((sum, section) => sum + section.pairs.length, 0);
}

export function flattenFolders(nodes: ReadonlyArray<FolderNode>): FolderNode[] {
  return nodes.flatMap((node) => [node, ...flattenFolders(node.children)]);
}
