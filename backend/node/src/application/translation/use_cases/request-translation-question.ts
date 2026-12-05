/**
 * request-translation-question.ts — harness 主动询问编排。
 *
 * 代码扫描候选、生成提问事件并等待用户决定；LLM/Agent 不参与判断或询问。
 * 事件只发到调用方传入的 DM groupId，不在这里创建或选择会话。
 */
import { randomUUID } from 'node:crypto';
import {
  TRANSLATION_PROMPT_RULES,
  type TranslationCandidate,
} from '../model/translation-prompt';

export type TranslationDecision = 'generate' | 'skip';

export interface TranslationQuestionData {
  question_id: string;
  pack_id: string;
  agent_id: string;
  rules: readonly string[];
  candidates: TranslationCandidate[];
  created_at: string;
}

export interface TranslationQuestionResolvedData {
  question_id: string;
  pack_id: string;
  decision: TranslationDecision;
  source_ids: string[];
  resolved_at: string;
}

export interface QuestionEvent {
  type: string;
  data: unknown;
}

export interface RequestTranslationQuestionDeps {
  listCandidates(packId: string): TranslationCandidate[];
  publish(groupId: string, event: QuestionEvent): void;
  now?(): string;
  newId?(): string;
}

export interface RequestTranslationQuestionResult {
  published: boolean;
  questionId?: string;
  candidateCount: number;
}

interface PendingQuestion {
  questionId: string;
  groupId: string;
  packId: string;
  candidates: TranslationCandidate[];
}

const pendingByKey = new Map<string, string>();
const pendingById = new Map<string, PendingQuestion>();

function questionKey(groupId: string, packId: string): string {
  return `${groupId}\u0000${packId}`;
}

/** 同一 DM + 知识包只保留一个待决提问，避免刷新页面时重复弹卡。 */
export function requestTranslationQuestion(
  input: { packId: string; groupId: string },
  deps: RequestTranslationQuestionDeps,
): RequestTranslationQuestionResult {
  const candidates = deps.listCandidates(input.packId);
  if (candidates.length === 0) return { published: false, candidateCount: 0 };

  const key = questionKey(input.groupId, input.packId);
  const existingId = pendingByKey.get(key);
  if (existingId && pendingById.has(existingId)) {
    return { published: false, questionId: existingId, candidateCount: candidates.length };
  }

  const questionId = (deps.newId ?? (() => randomUUID()))();
  const data: TranslationQuestionData = {
    question_id: questionId,
    pack_id: input.packId,
    agent_id: 'paper-translation-explainer',
    rules: TRANSLATION_PROMPT_RULES,
    candidates,
    created_at: (deps.now ?? (() => new Date().toISOString()))(),
  };
  pendingByKey.set(key, questionId);
  pendingById.set(questionId, {
    questionId,
    groupId: input.groupId,
    packId: input.packId,
    candidates,
  });
  deps.publish(input.groupId, { type: 'translation.question', data });
  return { published: true, questionId, candidateCount: candidates.length };
}

export interface DecideTranslationQuestionResult {
  found: boolean;
  questionId: string;
  decision: TranslationDecision;
  sourceIds: string[];
}

/** 用户决定回写：只接受该提问候选项里的 sourceId，防止越权生成。 */
export function decideTranslationQuestion(
  input: { questionId: string; decision: TranslationDecision; sourceIds: string[] },
  deps: {
    publish(groupId: string, event: QuestionEvent): void;
    now?(): string;
  },
): DecideTranslationQuestionResult {
  const question = pendingById.get(input.questionId);
  if (!question) {
    return { found: false, questionId: input.questionId, decision: input.decision, sourceIds: [] };
  }

  const allowed = new Set(question.candidates.map((candidate) => candidate.sourceId));
  const sourceIds = [...new Set(input.sourceIds)].filter((id) => allowed.has(id));
  pendingById.delete(input.questionId);
  pendingByKey.delete(questionKey(question.groupId, question.packId));

  const data: TranslationQuestionResolvedData = {
    question_id: input.questionId,
    pack_id: question.packId,
    decision: input.decision,
    source_ids: sourceIds,
    resolved_at: (deps.now ?? (() => new Date().toISOString()))(),
  };
  deps.publish(question.groupId, { type: 'translation.question.resolved', data });
  return { found: true, questionId: input.questionId, decision: input.decision, sourceIds };
}

/** 测试隔离用；运行时不调用。 */
export function resetTranslationQuestionsForTests(): void {
  pendingByKey.clear();
  pendingById.clear();
}
