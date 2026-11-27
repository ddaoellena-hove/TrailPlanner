import { describe, expect, it } from 'vitest';
import { HuginnLlmResponseSchema, huginnErrorCode, huginnOutputJson } from './huginn';

const sampleResponse = {
  model: 'qwen3-8b',
  revision: 'abc123',
  backend: 'llama_cpp',
  licence_class: 'open',
  routed: 'local',
  queued_ms: 3,
  run_ms: 812,
  output: {
    text: '{"summary":"Boucle courte."}',
    parsed: { summary: 'Boucle courte.' },
    finish_reason: 'stop',
    tokens_in: 900,
    tokens_out: 12,
    provider_model: null,
    cost_usd: 0,
  },
};

describe('HuginnLlmResponseSchema', () => {
  it('valide l’enveloppe de réponse de /v1/llm', () => {
    expect(HuginnLlmResponseSchema.safeParse(sampleResponse).success).toBe(true);
  });

  it('ignore les champs ajoutés par une version plus récente de Huginn', () => {
    expect(HuginnLlmResponseSchema.safeParse({ ...sampleResponse, extra: 1 }).success).toBe(true);
  });

  it('rejette une réponse sans output', () => {
    const withoutOutput: Record<string, unknown> = { ...sampleResponse };
    delete withoutOutput.output;
    expect(HuginnLlmResponseSchema.safeParse(withoutOutput).success).toBe(false);
  });
});

describe('huginnOutputJson', () => {
  const output = HuginnLlmResponseSchema.parse(sampleResponse).output;

  it('prend output.parsed quand Huginn l’a décodé', () => {
    expect(huginnOutputJson({ ...output, text: 'ignoré' })).toEqual({ summary: 'Boucle courte.' });
  });

  it('se rabat sur JSON.parse(output.text) quand parsed est absent ou null', () => {
    expect(huginnOutputJson({ ...output, parsed: null })).toEqual({ summary: 'Boucle courte.' });
    expect(huginnOutputJson({ ...output, parsed: undefined })).toEqual({ summary: 'Boucle courte.' });
  });

  it('renvoie null si le texte n’est pas du JSON', () => {
    expect(huginnOutputJson({ ...output, parsed: null, text: 'Voici la réponse : {' })).toBeNull();
  });
});

describe('huginnErrorCode', () => {
  it('renvoie le code machine du corps d’erreur', () => {
    expect(huginnErrorCode({ code: 'overloaded', message: 'queue full' })).toBe('overloaded');
    expect(huginnErrorCode({ code: 'exceeds_budget', message: 'x', max_grantable_gb: 2 })).toBe(
      'exceeds_budget',
    );
  });

  it('ne laisse passer aucun texte libre dans les journaux', () => {
    expect(huginnErrorCode({ code: 'Demande de David : 3 h', message: 'x' })).toBe('unknown');
    expect(huginnErrorCode('<html>')).toBe('unknown');
    expect(huginnErrorCode(null)).toBe('unknown');
  });
});
