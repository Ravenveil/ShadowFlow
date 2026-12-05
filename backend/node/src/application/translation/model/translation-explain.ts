/**
 * translation-explain.ts — 翻译讲解稿 harness 的纯领域规则。
 *
 * 设计约定：结构抽取、调用编排、硬校验全部由代码完成；Agent 只做单点生成。
 * - 代码抽取标题路径、段落、图；一段原文派一次翻译与一次讲解；一张图派一次图示讲解。
 * - 代码校验段落一一对应、标题路径一致、无比喻、公式必须为 LaTeX、每张图都有讲解。
 * 本文件禁止 import fs / sqlite / express / provider SDK。
 */

export const MANUSCRIPT_SCHEMA = 'shadowflow.translation/1' as const;
export const TRANSLATION_AGENT_ID = 'paper-translation-explainer';
export const MAX_SEGMENTS = 120;

export type TranslationStage = 'translate' | 'explain' | 'figure';

export interface FigureRef {
  id: string;
  label: string;
  caption: string;
  page?: number;
}

export interface DocSegment {
  id: string;
  headingPath: string[];
  source: string;
  /** 代码从该段原文抓到的图（不是 Agent 自己找的）。 */
  figures: FigureRef[];
  page?: number;
}

export interface StageResultItem {
  id: string;
  heading_path: string[];
  text: string;
}

export interface ManuscriptFigure {
  id: string;
  label: string;
  caption: string;
  explanation: string;
}

export interface ManuscriptPair {
  id: string;
  headingPath: string[];
  source: string;
  translation: string;
  explanation: string;
  figures: ManuscriptFigure[];
  page?: number;
}

export interface ManuscriptSection {
  headingPath: string[];
  pairs: ManuscriptPair[];
}

export interface TranslationManuscript {
  schema: typeof MANUSCRIPT_SCHEMA;
  packId: string;
  sourceId: string;
  sourceTitle: string;
  agentId: string;
  createdAt: string;
  sections: ManuscriptSection[];
}

export class TranslationRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TranslationRuleError';
  }
}

const KNOWN_HEADINGS = new Set([
  'abstract', 'introduction', 'background', 'related work', 'method', 'methods',
  'methodology', 'approach', 'experiments', 'experiment', 'results', 'discussion',
  'conclusion', 'conclusions', 'references', 'appendix', '摘要', '引言', '相关工作',
  '方法', '实验', '结果', '讨论', '结论', '参考文献',
]);

/** harness：从文本单元抽取标题路径、逐行段落与图引用。 */
export function buildDocSegments(
  units: ReadonlyArray<{ text: string; context?: Record<string, unknown> }>,
): DocSegment[] {
  const segments: DocSegment[] = [];
  let stack: string[] = [];
  let figureCount = 0;

  for (const unit of units) {
    const page = typeof unit.context?.page === 'number' ? unit.context.page : undefined;
    for (const rawLine of String(unit.text ?? '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const heading = detectHeading(line);
      if (heading) {
        stack = [...stack.slice(0, heading.level - 1), heading.title];
        continue;
      }
      if (segments.length >= MAX_SEGMENTS) {
        throw new TranslationRuleError(
          'TOO_MANY_PARAGRAPHS',
          `文献段落数超过 ${MAX_SEGMENTS}，请先拆分后再生成讲解稿`,
        );
      }
      const figures = detectFigures(line).map((figure) => ({
        ...figure,
        id: `fig${++figureCount}`,
        ...(page === undefined ? {} : { page }),
      }));
      segments.push({
        id: `p${segments.length + 1}`,
        headingPath: [...stack],
        source: line,
        figures,
        ...(page === undefined ? {} : { page }),
      });
    }
  }

  if (segments.length === 0) {
    throw new TranslationRuleError('EMPTY_SOURCE', '文献没有可讲解的正文段落');
  }
  return segments;
}

function detectHeading(line: string): { level: number; title: string } | null {
  const md = /^(#{1,6})\s+(.+)$/.exec(line);
  if (md) return { level: md[1].length, title: md[2].trim() };
  const numbered = /^(\d+(?:\.\d+)*)[\s.、]+([^\s].*)$/.exec(line);
  if (numbered && numbered[2].length <= 120) {
    return { level: numbered[1].split('.').length, title: line };
  }
  const normalized = line.replace(/[:：]$/, '').trim();
  if (KNOWN_HEADINGS.has(normalized.toLowerCase())) return { level: 1, title: line };
  if (/^[A-Z][A-Z0-9\s&/-]{3,60}$/.test(line)) return { level: 1, title: line };
  return null;
}

/** harness：识别图题，返回原始标签与编号；id 由调用方统一分配。 */
export function detectFigures(line: string): Array<Omit<FigureRef, 'id'>> {
  const found: Array<Omit<FigureRef, 'id'>> = [];
  const re = /(Figure|Fig\.|图)\s*(\d{1,3})(?:[.:：]\s*([^\n]{0,140}))?/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    found.push({
      label: `${match[1]} ${match[2]}`,
      caption: match[0].trim(),
    });
  }
  return found;
}

/** harness：校验逐段输出与原文严格对齐。 */
export function validateStageResults(
  segments: ReadonlyArray<DocSegment>,
  results: ReadonlyArray<StageResultItem>,
  stage: 'translate' | 'explain',
): void {
  if (results.length !== segments.length) {
    throw new TranslationRuleError(
      'SEGMENT_COUNT_MISMATCH',
      `${stage} 阶段返回 ${results.length} 段，原文为 ${segments.length} 段`,
    );
  }
  segments.forEach((segment, index) => {
    const result = results[index];
    if (!result || result.id !== segment.id) {
      throw new TranslationRuleError('SEGMENT_ORDER_MISMATCH', `${stage} 阶段第 ${index + 1} 段 id 不对应`);
    }
    if (JSON.stringify(result.heading_path ?? []) !== JSON.stringify(segment.headingPath)) {
      throw new TranslationRuleError('HEADING_PATH_MISMATCH', `${stage} 阶段第 ${index + 1} 段标题路径不一致`);
    }
    if (typeof result.text !== 'string' || !result.text.trim()) {
      throw new TranslationRuleError('EMPTY_STAGE_TEXT', `${stage} 阶段第 ${index + 1} 段为空`);
    }
  });
}

/** harness：代码抓到的每张图都必须有一份 Agent 讲解，且 id 不多不少。 */
export function validateFigureResults(
  figures: ReadonlyArray<FigureRef>,
  results: ReadonlyArray<StageResultItem>,
): void {
  if (results.length !== figures.length) {
    throw new TranslationRuleError(
      'FIGURE_COUNT_MISMATCH',
      `图示讲解返回 ${results.length} 条，原文抓到 ${figures.length} 张图`,
    );
  }
  const expected = new Set(figures.map((figure) => figure.id));
  for (const result of results) {
    if (!expected.has(result.id) || typeof result.text !== 'string' || !result.text.trim()) {
      throw new TranslationRuleError('FIGURE_RESULT_MISMATCH', `图示讲解 id 无效或为空：${result.id}`);
    }
    expected.delete(result.id);
  }
  if (expected.size > 0) {
    throw new TranslationRuleError('FIGURE_EXPLANATION_MISSING', '有图缺少讲解');
  }
}

/** harness：公式必须包在 $...$ 中。 */
export function assertLatexFormulas(texts: ReadonlyArray<string>): void {
  const mathRe = /[∑∫∀∃∈≤≥≈≠→⇔±∞αβγδθλμπσΔΩ√]|\d\s*[×÷]\s*\d|[A-Za-z]\s*=\s*[\d(]/;
  for (const text of texts) {
    const outside = text
      .replace(/\$[^$\n]+\$/g, '')
      .replace(/\\\[[\s\S]*?\\\]/g, '')
      .replace(/\\\([\s\S]*?\\\)/g, '');
    if (mathRe.test(outside)) {
      throw new TranslationRuleError('FORMULA_NOT_LATEX', '公式必须以 LaTeX 形式书写（$...$）');
    }
  }
}

/** harness：讲解禁止比喻（代码校验，不依赖提示词自觉）。 */
export function assertNoFigurativeLanguage(texts: ReadonlyArray<string>): void {
  const cnMeta = /(^|[^图影摄画想])(像|如同|仿佛|好比|犹如|宛若|好似)/;
  const enMeta = /\b(like\s+a|as\s+if)\b/i;
  for (const text of texts) {
    if (cnMeta.test(text) || enMeta.test(text)) {
      throw new TranslationRuleError('FIGURATIVE_LANGUAGE', '讲解段出现比喻/类比措辞');
    }
  }
}

export function assembleManuscript(
  input: Omit<TranslationManuscript, 'schema' | 'sections'> & {
    segments: ReadonlyArray<DocSegment>;
    translations: ReadonlyArray<StageResultItem>;
    explanations: ReadonlyArray<StageResultItem>;
    figureExplanations: ReadonlyArray<StageResultItem>;
  },
): TranslationManuscript {
  const { segments, translations, explanations, figureExplanations, ...meta } = input;
  validateStageResults(segments, translations, 'translate');
  validateStageResults(segments, explanations, 'explain');

  const figures = segments.flatMap((segment) => segment.figures);
  validateFigureResults(figures, figureExplanations);
  const explanationsByFigure = new Map(figureExplanations.map((item) => [item.id, item.text]));

  const pairs: ManuscriptPair[] = segments.map((segment, index) => ({
    id: segment.id,
    headingPath: [...segment.headingPath],
    source: segment.source,
    ...(segment.page === undefined ? {} : { page: segment.page }),
    translation: translations[index].text.trim(),
    explanation: explanations[index].text.trim(),
    figures: segment.figures.map((figure) => ({
      id: figure.id,
      label: figure.label,
      caption: figure.caption,
      explanation: explanationsByFigure.get(figure.id)!.trim(),
    })),
  }));

  assertNoFigurativeLanguage([
    ...pairs.map((pair) => pair.explanation),
    ...pairs.flatMap((pair) => pair.figures.map((figure) => figure.explanation)),
  ]);
  assertLatexFormulas([
    ...pairs.map((pair) => pair.translation),
    ...pairs.map((pair) => pair.explanation),
    ...pairs.flatMap((pair) => pair.figures.map((figure) => figure.explanation)),
  ]);

  const sections: ManuscriptSection[] = [];
  for (const pair of pairs) {
    const key = JSON.stringify(pair.headingPath);
    let section = sections[sections.length - 1];
    if (!section || JSON.stringify(section.headingPath) !== key) {
      section = { headingPath: [...pair.headingPath], pairs: [] };
      sections.push(section);
    }
    section.pairs.push(pair);
  }
  return { schema: MANUSCRIPT_SCHEMA, ...meta, sections };
}

/** 只描述输入/输出的数据契约，不承担规则约束。 */
export function buildStagePrompt(
  persona: string,
  stage: TranslationStage,
  items: ReadonlyArray<unknown>,
): { system: string; userMessage: string } {
  return {
    system: `${persona}\n按调用方给出的条目逐项生成，只输出 JSON 数组，字段与输入 id 对应。`,
    userMessage: JSON.stringify({ stage, items }, null, 2),
  };
}

/** harness：从模型输出中取 JSON 数组，容忍代码块。 */
export function extractJsonArray<T>(raw: string): T[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start < 0 || end <= start) {
    throw new TranslationRuleError('INVALID_LLM_JSON', '模型输出中没有 JSON 数组');
  }
  try {
    const value = JSON.parse(candidate.slice(start, end + 1));
    if (!Array.isArray(value)) throw new Error('not array');
    return value as T[];
  } catch (err) {
    throw new TranslationRuleError('INVALID_LLM_JSON', `模型 JSON 解析失败：${(err as Error).message}`);
  }
}

export function buildMarkdown(manuscript: TranslationManuscript): string {
  const lines: string[] = [
    `# ${manuscript.sourceTitle}`,
    '',
    `> 来源：${manuscript.sourceId} ｜ 生成时间：${manuscript.createdAt} ｜ Agent：${manuscript.agentId}`,
    '',
  ];
  for (const section of manuscript.sections) {
    section.headingPath.forEach((heading, index) => {
      lines.push(`${'#'.repeat(Math.min(index + 2, 6))} ${heading}`, '');
    });
    for (const pair of section.pairs) {
      lines.push(
        `### 原文（${pair.id}${pair.page === undefined ? '' : ` · 第 ${pair.page} 页`}）`,
        '', pair.source, '',
        '### 译文', '', pair.translation, '',
        '### 讲解', '', pair.explanation, '',
      );
      for (const figure of pair.figures) {
        lines.push(`### 图示讲解（${figure.label}）`, '', `> ${figure.caption}`, '', figure.explanation, '');
      }
    }
  }
  return `${lines.join('\n').trim()}\n`;
}
