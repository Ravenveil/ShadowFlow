/**
 * list-translation-candidates.ts — 扫描知识包里尚未生成讲解稿的 PDF。
 *
 * 只依赖接口：来源列表与稿件存在性由外部注入，模型层负责候选判定规则。
 */
import {
  buildTranslationCandidates,
  type TranslationCandidate,
  type TranslationPromptSource,
} from '../model/translation-prompt';

export interface ListTranslationCandidatesDeps {
  listSources(packId: string): ReadonlyArray<TranslationPromptSource>;
  hasManuscript(packId: string, sourceId: string): boolean;
}

export function listTranslationCandidates(
  packId: string,
  deps: ListTranslationCandidatesDeps,
): TranslationCandidate[] {
  return buildTranslationCandidates(deps.listSources(packId), (sourceId) =>
    deps.hasManuscript(packId, sourceId),
  );
}
