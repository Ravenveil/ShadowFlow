/**
 * generate-translation-explain.ts — 逐段翻译讲解用例编排。
 *
 * 只依赖接口：PDF 段落来源、Agent persona、LLM 调用、稿件落盘都由外部注入。
 * 业务规则（标题对齐、段落一一对应、禁止比喻）留在 translation/model。
 */

import {
  TRANSLATION_AGENT_ID,
  assembleManuscript,
  buildDocSegments,
  buildMarkdown,
  buildStagePrompt,
  extractJsonArray,
  type DocSegment,
  type ManuscriptPair,
  type StageResultItem,
  type TranslationManuscript,
} from '../model/translation-explain';

export interface TranslationSourceUnit {
  text: string;
  context?: Record<string, unknown>;
}

export interface TranslationLlmInput {
  provider: string;
  apiKey?: string;
  model?: string;
  system: string;
  userMessage: string;
  signal?: AbortSignal;
}

export interface TranslationDeps {
  loadPersona(agentId: string): string;
  parsePdf(data: Buffer): Promise<TranslationSourceUnit[]>;
  callLlm(input: TranslationLlmInput): Promise<string>;
  writeManuscript(
    packId: string,
    sourceId: string,
    payload: { manuscript: TranslationManuscript; markdown: string },
  ): { jsonPath: string; markdownPath: string };
}

export interface GenerateTranslationInput {
  packId: string;
  sourceId: string;
  sourceTitle: string;
  provider?: string;
  apiKey?: string;
  model?: string;
  signal?: AbortSignal;
  now?: () => string;
}

export interface GenerateTranslationResult {
  manuscript: TranslationManuscript;
  markdown: string;
  jsonPath: string;
  markdownPath: string;
  pairCount: number;
}

/** 由 route 传入已读取的 PDF 字节，避免 use case 直接碰 IO。 */
export async function generateTranslationFromPdf(
  input: GenerateTranslationInput & { pdf: Buffer },
  deps: TranslationDeps,
): Promise<GenerateTranslationResult> {
  const persona = deps.loadPersona(TRANSLATION_AGENT_ID);
  const units = await deps.parsePdf(input.pdf);
  const segments: DocSegment[] = buildDocSegments(units);

  const translatePrompt = buildStagePrompt(persona, 'translate', segments.map((segment) => ({
    id: segment.id,
    heading_path: segment.headingPath,
    source: segment.source,
  })));
  const rawTranslation = await deps.callLlm({
    provider: input.provider ?? 'anthropic',
    ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
    ...(input.model === undefined ? {} : { model: input.model }),
    ...translatePrompt,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const translations = extractJsonArray<StageResultItem>(rawTranslation);

  const explainPrompt = buildStagePrompt(persona, 'explain', segments.map((segment) => ({
    id: segment.id,
    heading_path: segment.headingPath,
    source: segment.source,
  })));
  const rawExplanation = await deps.callLlm({
    provider: input.provider ?? 'anthropic',
    ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
    ...(input.model === undefined ? {} : { model: input.model }),
    ...explainPrompt,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const explanations = extractJsonArray<StageResultItem>(rawExplanation);

  // harness：图由代码抓取后再单独派给 Agent，不让 Agent 自己决定要不要找图。
  const figureItems = segments.flatMap((segment) =>
    segment.figures.map((figure) => ({
      id: figure.id,
      heading_path: segment.headingPath,
      label: figure.label,
      caption: figure.caption,
      source: segment.source,
    })),
  );
  const figureExplanations: StageResultItem[] = [];
  if (figureItems.length > 0) {
    const figurePrompt = buildStagePrompt(persona, 'figure', figureItems);
    const rawFigure = await deps.callLlm({
      provider: input.provider ?? 'anthropic',
      ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
      ...(input.model === undefined ? {} : { model: input.model }),
      ...figurePrompt,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    figureExplanations.push(...extractJsonArray<StageResultItem>(rawFigure));
  }

  const manuscript = assembleManuscript({
    packId: input.packId,
    sourceId: input.sourceId,
    sourceTitle: input.sourceTitle,
    agentId: TRANSLATION_AGENT_ID,
    createdAt: (input.now ?? (() => new Date().toISOString()))(),
    segments,
    translations,
    explanations,
    figureExplanations,
  });
  const markdown = buildMarkdown(manuscript);
  const paths = deps.writeManuscript(input.packId, input.sourceId, { manuscript, markdown });

  return {
    manuscript,
    markdown,
    ...paths,
    pairCount: manuscript.sections.reduce((sum, section) => sum + section.pairs.length, 0),
  };
}

// 保留类型导出，避免调用方重复声明稿件形状。
export type { DocSegment, ManuscriptPair, StageResultItem, TranslationManuscript };
