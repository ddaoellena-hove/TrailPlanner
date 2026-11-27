import { describe, expect, it } from 'vitest';
import { HuginnLlmRequestSchema } from './huginn';
import {
  buildHuginnIntentRequest,
  buildIntentUserPrompt,
  HUGINN_INTENT_SYSTEM_PROMPT,
  INTENT_SYSTEM_PROMPT,
  INTENT_TOOL,
  mergeIntentQuery,
  parseIntentToolResult,
} from './intent';

describe('parseIntentToolResult', () => {
  it('valide un résultat complet', () => {
    const result = parseIntentToolResult({
      summary: 'Une boucle de 3 h au calme, chiens admis.',
      maxDriveMin: 30,
      minDistanceKm: 8,
      maxDistanceKm: 12,
      maxDurationMin: 200,
      maxElevationGainM: 400,
      maxPavedRatio: 0.1,
      withDog: true,
      loopsOnly: true,
      intent: { scenic: 0.3, isolation: 0.9, heritage: 0.2, novelty: 0.6 },
    });
    expect(result).not.toBeNull();
    expect(result?.withDog).toBe(true);
    expect(result?.intent?.isolation).toBe(0.9);
  });

  it('accepte un résultat partiel (seulement quelques champs)', () => {
    const result = parseIntentToolResult({ summary: 'Court et facile.', maxDistanceKm: 8 });
    expect(result).not.toBeNull();
    expect(result?.maxDistanceKm).toBe(8);
    expect(result?.withDog).toBeUndefined();
  });

  it('rejette un résultat sans summary', () => {
    expect(parseIntentToolResult({ maxDistanceKm: 8 })).toBeNull();
  });

  it('rejette une valeur hors plage', () => {
    expect(
      parseIntentToolResult({ summary: 'x', maxDriveMin: 999 }),
    ).toBeNull();
    expect(
      parseIntentToolResult({ summary: 'x', maxPavedRatio: 2 }),
    ).toBeNull();
    expect(
      parseIntentToolResult({ summary: 'x', maxElevationGainM: -5 }),
    ).toBeNull();
  });

  it('rejette des coordonnées injectées dans le résultat', () => {
    expect(
      parseIntentToolResult({
        summary: 'x',
        origin: { lat: 48.85, lng: 2.35 },
      }),
    ).not.toBeNull(); // zod ignore les clés inconnues par défaut — mais on vérifie surtout qu'aucun champ origin n'existe dans le schéma
    const result = parseIntentToolResult({ summary: 'x', origin: { lat: 1, lng: 2 } });
    expect(result).not.toBeNull();
    expect('origin' in (result ?? {})).toBe(false);
  });

  it('rejette une intent avec une valeur hors [0,1]', () => {
    expect(
      parseIntentToolResult({ summary: 'x', intent: { scenic: 1.5 } }),
    ).toBeNull();
  });
});

describe('mergeIntentQuery', () => {
  const base = {
    origin: { lat: 49.44, lng: 1.09 },
    maxDriveMin: 45,
    minDistanceKm: 5,
    maxDistanceKm: 15,
    withDog: false,
    loopsOnly: true,
    limit: 12,
    diversityLambda: 0.72,
  };

  it('applique les valeurs du LLM par-dessus la base', () => {
    const merged = mergeIntentQuery(base, {
      summary: 'Boucle courte avec chien.',
      maxDistanceKm: 10,
      withDog: true,
      intent: { isolation: 0.9 },
    });
    expect(merged.maxDistanceKm).toBe(10);
    expect(merged.withDog).toBe(true);
    expect(merged.maxDriveMin).toBe(45); // inchangé
    expect(merged.intent?.isolation).toBe(0.9);
    expect(merged.intent?.scenic).toBe(0.5); // défaut
  });

  it('garde toujours l’origine de la base, jamais celle du LLM', () => {
    const merged = mergeIntentQuery(base, { summary: 'x' });
    expect(merged.origin).toEqual({ lat: 49.44, lng: 1.09 });
  });

  it('corrige maxDistanceKm < minDistanceKm après fusion', () => {
    const merged = mergeIntentQuery(
      { ...base, minDistanceKm: 20 },
      { summary: 'x', maxDistanceKm: 10 },
    );
    expect(merged.maxDistanceKm).toBe(20);
  });

  it('conserve limit et diversityLambda de la base', () => {
    const merged = mergeIntentQuery(base, { summary: 'x' });
    expect(merged.limit).toBe(12);
    expect(merged.diversityLambda).toBe(0.72);
  });
});

describe('buildIntentUserPrompt', () => {
  it('inclut la phrase de David et l’origine nommée', () => {
    const prompt = buildIntentUserPrompt('3 h au calme avec le chien', { lat: 49.44, lng: 1.09 }, 'Rouen');
    expect(prompt).toContain('3 h au calme avec le chien');
    expect(prompt).toContain('Rouen');
    expect(prompt).toContain('49.4400');
  });

  it('fonctionne sans nom d’origine', () => {
    const prompt = buildIntentUserPrompt('boucle facile', { lat: 48.85, lng: 2.35 });
    expect(prompt).toContain('48.8500');
    expect(prompt).toContain('boucle facile');
  });
});

describe('INTENT_TOOL / INTENT_SYSTEM_PROMPT', () => {
  it('expose un outil nommé build_discovery_query avec un schéma JSON', () => {
    expect(INTENT_TOOL.name).toBe('build_discovery_query');
    expect(INTENT_TOOL.parameters).toMatchObject({ type: 'object' });
  });

  it('le prompt système interdit les coordonnées et les durées générées', () => {
    expect(INTENT_SYSTEM_PROMPT).toContain('JAMAIS de coordonnées');
  });
});

describe('buildHuginnIntentRequest', () => {
  const request = buildHuginnIntentRequest('3 h au calme', { lat: 49.4431, lng: 1.0993 }, 'Rouen');

  it('impose local_only : la requête porte la position de départ', () => {
    expect(request).toMatchObject({
      app: 'itinera',
      class: 'interactive',
      privacy: 'local_only',
      model: 'qwen3-8b',
      input: { max_tokens: 1024, temperature: 0, feature: 'intent' },
    });
    expect(request.input.messages[1]?.content).toContain('49.4431');
  });

  it('contraint la sortie par le même schéma JSON que l’outil des fournisseurs distants', () => {
    expect(request.input.json_schema).toEqual(INTENT_TOOL.parameters);
  });

  it('passe un message système puis le prompt utilisateur habituel', () => {
    expect(request.input.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(request.input.messages[0]?.content).toBe(HUGINN_INTENT_SYSTEM_PROMPT);
    expect(request.input.messages[1]?.content).toBe(
      buildIntentUserPrompt('3 h au calme', { lat: 49.4431, lng: 1.0993 }, 'Rouen'),
    );
  });

  it('respecte le contrat de l’enveloppe Huginn', () => {
    expect(HuginnLlmRequestSchema.safeParse(request).success).toBe(true);
  });
});

describe('HUGINN_INTENT_SYSTEM_PROMPT', () => {
  it('reprend les règles et la description de l’outil, sans parler d’outil', () => {
    expect(HUGINN_INTENT_SYSTEM_PROMPT).toContain('JAMAIS de coordonnées');
    expect(HUGINN_INTENT_SYSTEM_PROMPT).toContain(INTENT_TOOL.description);
    expect(HUGINN_INTENT_SYSTEM_PROMPT).not.toContain('build_discovery_query');
  });

  it('demande explicitement un seul objet JSON, avec des chaînes courtes', () => {
    expect(HUGINN_INTENT_SYSTEM_PROMPT).toContain('uniquement par un seul objet JSON');
    expect(HUGINN_INTENT_SYSTEM_PROMPT).toContain('300 caractères au plus');
  });

  it('laisse inchangé le prompt des fournisseurs distants', () => {
    expect(INTENT_SYSTEM_PROMPT).toContain("via l'outil build_discovery_query");
    expect(INTENT_SYSTEM_PROMPT).not.toContain('Format de la réponse');
  });
});
