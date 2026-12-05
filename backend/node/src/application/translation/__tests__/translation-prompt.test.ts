import { describe, expect, it, beforeEach } from 'vitest';
import {
  buildTranslationCandidates,
  TRANSLATION_PROMPT_RULES,
} from '../model/translation-prompt';
import {
  decideTranslationQuestion,
  requestTranslationQuestion,
  resetTranslationQuestionsForTests,
} from '../use_cases/request-translation-question';

describe('translation prompt harness', () => {
  beforeEach(() => resetTranslationQuestionsForTests());

  it('selects only PDFs without a manuscript and sorts by folder path', () => {
    const sources = [
      { source_id: 'b', filename: 'b.pdf', metadata: { source_path: 'z/b.pdf' } },
      { source_id: 'a', filename: 'a.pdf', metadata: { source_path: 'a/a.pdf' } },
      { source_id: 'txt', filename: 'note.txt' },
      { source_id: 'done', filename: 'done.pdf' },
    ];
    const candidates = buildTranslationCandidates(sources, (id) => id === 'done');
    expect(candidates.map((item) => item.sourceId)).toEqual(['a', 'b']);
    expect(candidates[0].sourcePath).toBe('a/a.pdf');
  });

  it('publishes one question per pack and DM, with hardcoded rules in the event', () => {
    const events: Array<{ groupId: string; type: string; data: any }> = [];
    const deps = {
      listCandidates: () => [{ sourceId: 's1', filename: 'paper.pdf', sourcePath: 'papers/paper.pdf' }],
      publish: (groupId: string, event: { type: string; data: unknown }) => {
        events.push({ groupId, type: event.type, data: event.data });
      },
      newId: () => 'question-1',
      now: () => '2026-11-28T00:00:00.000Z',
    };

    const first = requestTranslationQuestion({ packId: 'pack-1', groupId: 'dm-1' }, deps);
    const second = requestTranslationQuestion({ packId: 'pack-1', groupId: 'dm-1' }, deps);

    expect(first.published).toBe(true);
    expect(second.published).toBe(false);
    expect(second.questionId).toBe('question-1');
    expect(events).toHaveLength(1);
    expect(events[0].groupId).toBe('dm-1');
    expect(events[0].type).toBe('translation.question');
    expect(events[0].data.rules).toEqual([...TRANSLATION_PROMPT_RULES]);
  });

  it('publishes a resolved event with only allowed source ids', () => {
    const events: Array<{ groupId: string; type: string; data: any }> = [];
    const publish = (groupId: string, event: { type: string; data: unknown }) => {
      events.push({ groupId, type: event.type, data: event.data });
    };
    requestTranslationQuestion(
      { packId: 'pack-1', groupId: 'dm-1' },
      {
        listCandidates: () => [
          { sourceId: 's1', filename: 'a.pdf', sourcePath: '' },
          { sourceId: 's2', filename: 'b.pdf', sourcePath: '' },
        ],
        publish,
        newId: () => 'question-2',
      },
    );

    const result = decideTranslationQuestion(
      { questionId: 'question-2', decision: 'generate', sourceIds: ['s2', 'not-allowed'] },
      { publish },
    );

    expect(result.found).toBe(true);
    expect(result.sourceIds).toEqual(['s2']);
    expect(events.at(-1)?.type).toBe('translation.question.resolved');
    expect(events.at(-1)?.data.source_ids).toEqual(['s2']);
  });
});
