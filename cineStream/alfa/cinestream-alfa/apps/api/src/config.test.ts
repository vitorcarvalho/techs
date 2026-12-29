import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('loadConfig', () => {
  it('valores por omissão seguros', () => {
    const c = loadConfig({ DATABASE_URL: 'postgres://x' });
    expect(c).toMatchObject({
      port: 4000,
      mediaRoot: '/srv/media',
      sessionDays: 30,
      cookieSecure: false,
      uploadEndpoint: '/files/',
      seedOnStart: true,
    });
  });

  it('lê as variáveis de ambiente', () => {
    const c = loadConfig({ DATABASE_URL: 'postgres://x', PORT: '5000', COOKIE_SECURE: 'true', SEED_ON_START: 'false', UPLOAD_CHUNK_SIZE: '1024' });
    expect(c).toMatchObject({ port: 5000, cookieSecure: true, seedOnStart: false, uploadChunkSize: 1024 });
  });

  it('falha sem DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });
});
