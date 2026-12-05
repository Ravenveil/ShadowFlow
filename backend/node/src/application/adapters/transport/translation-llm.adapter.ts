/**
 * translation-llm.adapter.ts — 翻译讲解用例的 LLM transport 适配器。
 *
 * use case 只认 callLlm 接口；provider SDK 细节收在此处，路由不直接调 SDK。
 */

import { callProvider } from './api-clients';

export interface TranslationCallInput {
  provider: string;
  apiKey?: string;
  model?: string;
  system: string;
  userMessage: string;
  signal?: AbortSignal;
}

export async function callTranslationLlm(input: TranslationCallInput): Promise<string> {
  const provider = input.provider || 'anthropic';
  let text = '';
  try {
    for await (const chunk of callProvider(provider, {
      systemPrompt: input.system,
      userMessage: input.userMessage,
      ...(input.model === undefined ? {} : { model: input.model }),
      max_tokens: 8192,
      temperature: 0.2,
      ...(input.apiKey === undefined ? {} : { api_key: input.apiKey }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    })) {
      if (input.signal?.aborted) throw new Error('aborted');
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      else if (chunk.type === 'error') throw new Error(chunk.message || 'PROVIDER_ERROR');
    }
  } catch (err) {
    throw new Error(`翻译讲解模型调用失败：${(err as Error).message ?? String(err)}`);
  }
  if (!text.trim()) throw new Error('翻译讲解模型返回空内容');
  return text;
}
