/**
 * translation-prompt.ts — 翻译讲解提问卡的 harness 规则层。
 *
 * 这里的规则是代码硬约束，不写进 Agent persona：
 *   - 哪些 PDF 需要询问（PDF 且没有讲解稿）；
 *   - 提问卡上方展示的规则文案；
 *   - 候选来源的展示形状。
 */

export const TRANSLATION_AGENT_ID = 'paper-translation-explainer';

/** 提问卡上方的硬编码规则；由后端随事件下发，前端只渲染。 */
export const TRANSLATION_PROMPT_RULES: readonly string[] = [
  '按原文标题层级逐段对齐：一段原文对应一段译文和一段讲解。',
  '公式统一用 LaTeX 书写。',
  '代码识别到的每张图都要有图示讲解。',
  '讲解通俗易懂，不使用比喻。',
];

export interface TranslationPromptSource {
  source_id?: string;
  filename?: string;
  source_name?: string;
  extension?: string;
  metadata?: Record<string, unknown>;
}

export interface TranslationCandidate {
  sourceId: string;
  filename: string;
  sourcePath: string;
}

export function isTranslationPdfSource(source: TranslationPromptSource): boolean {
  const extension = (source.extension ?? '').toLowerCase();
  if (extension) return extension === '.pdf';
  return /\.(pdf)$/i.test(source.filename ?? source.source_name ?? '');
}

/** metadata.source_path 是文件夹导入时写入的相对路径；上传文件落空字符串。 */
export function translationSourcePath(source: TranslationPromptSource): string {
  const raw = source.metadata?.source_path;
  return typeof raw === 'string' ? raw.replace(/\\/g, '/') : '';
}

/**
 * 候选判定：只选当前有效来源里的 PDF，且尚未生成讲解稿。
 * hasManuscript 由仓储适配注入，模型层不碰 IO。
 */
export function buildTranslationCandidates(
  sources: ReadonlyArray<TranslationPromptSource>,
  hasManuscript: (sourceId: string) => boolean,
): TranslationCandidate[] {
  return sources
    .filter((source) => {
      const id = source.source_id ?? '';
      return Boolean(id) && isTranslationPdfSource(source) && !hasManuscript(id);
    })
    .map((source) => ({
      sourceId: source.source_id ?? '',
      filename: source.filename ?? source.source_name ?? source.source_id ?? '',
      sourcePath: translationSourcePath(source),
    }))
    .sort((a, b) => {
      const folder = a.sourcePath.localeCompare(b.sourcePath, 'zh-CN');
      return folder !== 0 ? folder : a.filename.localeCompare(b.filename, 'zh-CN');
    });
}
