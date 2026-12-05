import { describe, expect, it } from 'vitest';
import { ROUTES } from './client';

describe('translation route contract', () => {
  it('keeps the translation endpoint in the single ROUTES table', () => {
    expect(ROUTES.packTranslation('pack 1', 'source/2')).toBe(
      '/api/memory-bank/packs/pack%201/sources/source%2F2/translation',
    );
  });

  it('keeps harness question endpoints in the single ROUTES table', () => {
    expect(ROUTES.packTranslationCandidates('pack 1')).toBe(
      '/api/memory-bank/packs/pack%201/translation-candidates',
    );
    expect(ROUTES.packTranslationQuestion('pack 1')).toBe(
      '/api/memory-bank/packs/pack%201/translation-question',
    );
    expect(ROUTES.packTranslationQuestionDecision('pack 1', 'q/1')).toBe(
      '/api/memory-bank/packs/pack%201/translation-questions/q%2F1/decide',
    );
  });
});
