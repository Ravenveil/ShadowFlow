import { describe, expect, it, vi } from 'vitest';
import {
  TranslationRuleError,
  assertLatexFormulas,
  buildDocSegments,
  buildMarkdown,
  validateFigureResults,
  validateStageResults,
  type StageResultItem,
} from '../model/translation-explain';
import {
  generateTranslationFromPdf,
  type TranslationDeps,
} from '../use_cases/generate-translation-explain';

const units = [
  {
    text: '1 Introduction\n本文提出一种方法。\nFigure 1: 方法流程图。\n数据集包含三类样本。',
    context: { page: 1 },
  },
];

function segments() {
  return buildDocSegments(units);
}

function resultFor(items: Array<{ id: string; headingPath: string[] }>, texts: string[]): StageResultItem[] {
  return items.map((item, index) => ({
    id: item.id,
    heading_path: item.headingPath,
    text: texts[index],
  }));
}

function makeDeps(figureText = '该图展示方法的两个步骤。'): TranslationDeps {
  const segs = segments();
  const translations = resultFor(segs, segs.map((s) => `${s.source}（译文）`));
  const explanations = resultFor(segs, segs.map(() => '该段说明论文的研究起点。'));
  const figures = segs.flatMap((s) => s.figures.map((f) => ({ id: f.id, headingPath: s.headingPath })));
  return {
    loadPersona: vi.fn(() => '你是翻译讲解执行角色。'),
    parsePdf: vi.fn(async () => units),
    callLlm: vi.fn(async (input) => {
      const stage = /"stage": "translate"/.test(input.userMessage)
        ? 'translate'
        : /"stage": "explain"/.test(input.userMessage)
          ? 'explain'
          : 'figure';
      if (stage === 'translate') return JSON.stringify(translations);
      if (stage === 'explain') return JSON.stringify(explanations);
      return JSON.stringify(resultFor(figures, [figureText]));
    }),
    writeManuscript: vi.fn(() => ({ jsonPath: '/tmp/a.json', markdownPath: '/tmp/a.md' })),
  };
}

describe('translation harness rules', () => {
  it('代码抽取标题路径、段落与图，不依赖 Agent 找图', () => {
    const segs = segments();
    expect(segs).toHaveLength(3);
    expect(segs[0].headingPath).toEqual(['1 Introduction']);
    expect(segs[1].headingPath).toEqual(['1 Introduction']);
    expect(segs.flatMap((s) => s.figures)).toHaveLength(1);
    expect(segs[1].figures[0].label).toBe('Figure 1');
  });

  it('拒绝段落数量不一致', () => {
    const segs = segments();
    expect(() => validateStageResults(segs, [resultFor(segs, ['a'])[0]], 'translate')).toThrow(
      TranslationRuleError,
    );
  });

  it('拒绝比喻讲解', async () => {
    const deps = makeDeps();
    (deps.callLlm as ReturnType<typeof vi.fn>).mockImplementation(async (input) => {
      const segs = segments();
      if (/"stage": "translate"/.test(input.userMessage)) {
        return JSON.stringify(resultFor(segs, segs.map(() => '译文')));
      }
      if (/"stage": "explain"/.test(input.userMessage)) {
        return JSON.stringify(resultFor(segs, segs.map(() => '该方法像一条流水线。')));
      }
      return JSON.stringify(
        resultFor(segs.flatMap((s) => s.figures.map((f) => ({ id: f.id, headingPath: s.headingPath }))), ['图示讲解']),
      );
    });
    await expect(
      generateTranslationFromPdf(
        { packId: 'p', sourceId: 's', sourceTitle: 'paper', pdf: Buffer.from('x') },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'FIGURATIVE_LANGUAGE' });
  });

  it('公式必须写成 LaTeX', () => {
    expect(() => assertLatexFormulas(['误差为 α = 0.5'])).toThrow(TranslationRuleError);
    expect(() => assertLatexFormulas(['误差为 $\\alpha = 0.5$'])).not.toThrow();
  });

  it('代码抓到的每张图必须有讲解', () => {
    const figures = segments().flatMap((s) => s.figures);
    expect(() => validateFigureResults(figures, [])).toThrow(TranslationRuleError);
  });

  it('harness 编排三段调用并产出对齐稿件', async () => {
    const deps = makeDeps();
    const result = await generateTranslationFromPdf(
      { packId: 'p', sourceId: 's', sourceTitle: 'paper', pdf: Buffer.from('x') },
      deps,
    );
    expect(deps.callLlm).toHaveBeenCalledTimes(3);
    expect(result.pairCount).toBe(3);
    expect(result.manuscript.schema).toBe('shadowflow.translation/1');
    expect(buildMarkdown(result.manuscript)).toContain('### 图示讲解（Figure 1）');
    expect(deps.writeManuscript).toHaveBeenCalledTimes(1);
  });
});
