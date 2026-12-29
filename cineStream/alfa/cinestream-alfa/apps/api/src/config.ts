export type Config = {
  port: number;
  databaseUrl: string;
  mediaRoot: string;
  sessionDays: number;
  /** Ligar quando houver HTTPS. */
  cookieSecure: boolean;
  uploadEndpoint: string;
  uploadChunkSize: number;
  /** Cache das decisões de `/internal/media/authorize`. */
  authorizeCacheMs: number;
  seedOnStart: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const required = (name: string): string => {
    const v = env[name];
    if (!v) throw new Error(`Falta a variável de ambiente ${name}`);
    return v;
  };
  return {
    port: Number(env.PORT ?? 4000),
    databaseUrl: required('DATABASE_URL'),
    mediaRoot: env.MEDIA_ROOT ?? '/srv/media',
    sessionDays: Number(env.SESSION_DAYS ?? 30),
    cookieSecure: env.COOKIE_SECURE === 'true',
    uploadEndpoint: env.UPLOAD_ENDPOINT ?? '/files/',
    uploadChunkSize: Number(env.UPLOAD_CHUNK_SIZE ?? 50 * 1024 * 1024),
    authorizeCacheMs: Number(env.AUTHORIZE_CACHE_MS ?? 30_000),
    seedOnStart: env.SEED_ON_START !== 'false',
  };
}
