/** Funções puras: análise do ffprobe e argumentos do ffmpeg (guia 04 §3). Testáveis sem ffmpeg. */

export type ProbeSummary = {
  durationMs: number | null;
  /** Já com a rotação aplicada. */
  width: number;
  height: number;
  hasAudio: boolean;
};

type ProbeStream = {
  codec_type?: string;
  width?: number;
  height?: number;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
};

export class NoVideoStreamError extends Error {
  constructor() {
    super('O ficheiro não tem vídeo');
  }
}

export function summarizeProbe(probe: { streams?: ProbeStream[]; format?: { duration?: string } }): ProbeSummary {
  const video = probe.streams?.find((s) => s.codec_type === 'video' && s.width && s.height);
  if (!video) throw new NoVideoStreamError();
  const rotation = Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
  const quarter = Math.abs(rotation) % 180 === 90;
  const seconds = Number(probe.format?.duration);
  return {
    durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
    width: quarter ? video.height! : video.width!,
    height: quarter ? video.width! : video.height!,
    hasAudio: probe.streams?.some((s) => s.codec_type === 'audio') ?? false,
  };
}

export type Variant = { shortSide: number; maxrateK: number; crf: number };

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** Altura de saída referida ao lado menor, para vídeo vertical não ficar minúsculo. */
export function planVariants(width: number, height: number): Variant[] {
  const short = Math.min(width, height);
  if (short >= 480) {
    return [
      { shortSide: even(Math.min(720, short)), maxrateK: 3000, crf: 21 },
      { shortSide: 360, maxrateK: 800, crf: 23 },
    ];
  }
  return [{ shortSide: even(short), maxrateK: 800, crf: 23 }];
}

export function buildFfmpegArgs(input: string, outDir: string, probe: ProbeSummary): string[] {
  const variants = planVariants(probe.width, probe.height);
  const portrait = probe.height > probe.width;
  const scale = (s: number) => (portrait ? `scale=${s}:-2` : `scale=-2:${s}`);
  const n = variants.length;

  const filter =
    n === 1
      ? `[0:v]${scale(variants[0].shortSide)}[v0]`
      : `[0:v]split=${n}${variants.map((_, i) => `[s${i}]`).join('')};` +
        variants.map((v, i) => `[s${i}]${scale(v.shortSide)}[v${i}]`).join(';');

  const args = ['-hide_banner', '-y', '-i', input, '-filter_complex', filter];
  variants.forEach((_, i) => {
    args.push('-map', `[v${i}]`);
    if (probe.hasAudio) args.push('-map', '0:a:0');
  });
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p');
  variants.forEach((v, i) => {
    args.push(`-crf:v:${i}`, String(v.crf), `-maxrate:v:${i}`, `${v.maxrateK}k`, `-bufsize:v:${i}`, `${v.maxrateK * 2}k`);
  });
  args.push('-force_key_frames', 'expr:gte(t,n_forced*2)');
  if (probe.hasAudio) args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000');
  args.push(
    '-f', 'hls',
    '-hls_time', '6',
    '-hls_playlist_type', 'vod',
    '-hls_flags', 'independent_segments',
    '-hls_segment_filename', `${outDir}/v%v/seg_%05d.ts`,
    '-master_pl_name', 'master.m3u8',
    '-var_stream_map', variants.map((_, i) => (probe.hasAudio ? `v:${i},a:${i}` : `v:${i}`)).join(' '),
    `${outDir}/v%v/index.m3u8`,
  );
  return args;
}

/** Lê `out_time_us=…` (ou `out_time_ms`, que apesar do nome também vem em microssegundos). */
export function progressPct(line: string, durationMs: number | null): number | null {
  if (!durationMs) return null;
  const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
  if (!m) return null;
  const pct = Math.floor(Number(m[1]) / 1000 / durationMs * 100);
  return Math.max(0, Math.min(99, pct));
}

/** Mensagem legível para o dono a partir do stderr do ffmpeg/ffprobe. */
export function userMessageFrom(err: unknown, stderr: string): string {
  if (err instanceof NoVideoStreamError) return err.message;
  if (/Invalid data found when processing input|moov atom not found/i.test(stderr)) return 'Ficheiro corrompido ou formato não suportado';
  const last = stderr.trim().split('\n').filter(Boolean).pop();
  return last ? `Falhou o processamento: ${last.slice(0, 200)}` : 'Falhou o processamento';
}
