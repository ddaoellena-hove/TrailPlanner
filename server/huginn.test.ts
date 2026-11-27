import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveHuginnConfig } from './huginn';

const HOME = '/Users/test';

describe('resolveHuginnConfig (HUGINN_MODE)', () => {
  it('est désactivé par défaut (inprocess)', () => {
    expect(resolveHuginnConfig({}, HOME)).toBeUndefined();
    expect(resolveHuginnConfig({ HUGINN_MODE: 'inprocess' }, HOME)).toBeUndefined();
    expect(resolveHuginnConfig({ HUGINN_MODE: 'HUGINN' }, HOME)).toBeUndefined();
  });

  it('vise 127.0.0.1:8800 et le jeton de ~/Huginn en mode huginn', () => {
    expect(resolveHuginnConfig({ HUGINN_MODE: 'huginn' }, HOME)).toEqual({
      baseUrl: 'http://127.0.0.1:8800',
      tokenFile: path.join(HOME, 'Huginn', 'config', 'client-tokens', 'itinera'),
    });
  });

  it('accepte HUGINN_URL et HUGINN_HOME', () => {
    expect(
      resolveHuginnConfig(
        { HUGINN_MODE: 'huginn', HUGINN_URL: 'http://127.0.0.1:9900/', HUGINN_HOME: '/opt/huginn' },
        HOME,
      ),
    ).toEqual({
      baseUrl: 'http://127.0.0.1:9900',
      tokenFile: path.join('/opt/huginn', 'config', 'client-tokens', 'itinera'),
    });
  });
});
