import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs, NoVideoStreamError, planVariants, progressPct, summarizeProbe, userMessageFrom } from './ffmpeg-args';

describe('summarizeProbe', () => {
  it('lê duração, dimensões e áudio', () => {
    const s = summarizeProbe({
      streams: [{ codec_type: 'video', width: 1920, height: 1080 }, { codec_type: 'audio' }],
      format: { duration: '12.5' },
    });
    expect(s).toEqual({ durationMs: 12500, width: 1920, height: 1080, hasAudio: true });
  });

  it('aplica a rotação do telemóvel (side_data e tag antiga)', () => {
    const a = summarizeProbe({ streams: [{ codec_type: 'video', width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] }] });
    expect([a.width, a.height]).toEqual([1080, 1920]);
    const b = summarizeProbe({ streams: [{ codec_type: 'video', width: 1920, height: 1080, tags: { rotate: '270' } }] });
    expect([b.width, b.height]).toEqual([1080, 1920]);
    const c = summarizeProbe({ streams: [{ codec_type: 'video', width: 1920, height: 1080, tags: { rotate: '180' } }] });
    expect([c.width, c.height]).toEqual([1920, 1080]);
  });

  it('sem vídeo falha com mensagem legível', () => {
    expect(() => summarizeProbe({ streams: [{ codec_type: 'audio' }] })).toThrow(NoVideoStreamError);
    expect(() => summarizeProbe({})).toThrow('O ficheiro não tem vídeo');
  });

  it('duração inválida fica null', () => {
    expect(summarizeProbe({ streams: [{ codec_type: 'video', width: 2, height: 2 }], format: { duration: 'N/A' } }).durationMs).toBeNull();
  });
});

describe('planVariants', () => {
  it('1080p → 720 + 360', () => {
    expect(planVariants(1920, 1080).map((v) => v.shortSide)).toEqual([720, 360]);
  });
  it('vertical 1080×1920 usa o lado menor', () => {
    expect(planVariants(1080, 1920).map((v) => v.shortSide)).toEqual([720, 360]);
  });
  it('entre 480 e 720 mantém a resolução (par)', () => {
    expect(planVariants(1000, 541).map((v) => v.shortSide)).toEqual([540, 360]);
  });
  it('baixa resolução → uma só variante', () => {
    expect(planVariants(640, 360).map((v) => v.shortSide)).toEqual([360]);
  });
});

describe('buildFfmpegArgs', () => {
  it('horizontal com áudio: duas variantes, mapa de streams e HLS', () => {
    const args = buildFfmpegArgs('/in.mov', '/out', { width: 1920, height: 1080, hasAudio: true, durationMs: 1000 });
    const joined = args.join(' ');
    expect(joined).toContain('[0:v]split=2[s0][s1];[s0]scale=-2:720[v0];[s1]scale=-2:360[v1]');
    expect(args.filter((a) => a === '0:a:0')).toHaveLength(2);
    expect(joined).toContain('-var_stream_map v:0,a:0 v:1,a:1');
    expect(joined).toContain('-pix_fmt yuv420p');
    expect(joined).toContain('-force_key_frames expr:gte(t,n_forced*2)');
    expect(joined).toContain('-c:a aac');
    expect(args.at(-1)).toBe('/out/v%v/index.m3u8');
  });

  it('vertical escala pela largura', () => {
    const joined = buildFfmpegArgs('/in', '/out', { width: 1080, height: 1920, hasAudio: true, durationMs: 1 }).join(' ');
    expect(joined).toContain('scale=720:-2');
  });

  it('sem áudio não mapeia nem codifica áudio', () => {
    const args = buildFfmpegArgs('/in', '/out', { width: 1280, height: 720, hasAudio: false, durationMs: 1 });
    expect(args).not.toContain('0:a:0');
    expect(args).not.toContain('-c:a');
    expect(args.join(' ')).toContain('-var_stream_map v:0 v:1');
  });

  it('uma variante não usa split', () => {
    const joined = buildFfmpegArgs('/in', '/out', { width: 640, height: 360, hasAudio: true, durationMs: 1 }).join(' ');
    expect(joined).toContain('[0:v]scale=-2:360[v0]');
    expect(joined).not.toContain('split');
    expect(joined).toContain('-var_stream_map v:0,a:0');
  });
});

describe('progresso e mensagens', () => {
  it('converte out_time_us/out_time_ms (microssegundos) em percentagem', () => {
    expect(progressPct('out_time_us=5000000', 10_000)).toBe(50);
    expect(progressPct('out_time_ms=5000000', 10_000)).toBe(50);
    expect(progressPct('out_time_us=20000000', 10_000)).toBe(99);
    expect(progressPct('frame=10', 10_000)).toBeNull();
    expect(progressPct('out_time_us=1', null)).toBeNull();
  });

  it('mensagens legíveis', () => {
    expect(userMessageFrom(new NoVideoStreamError(), '')).toBe('O ficheiro não tem vídeo');
    expect(userMessageFrom(new Error('x'), 'blah\nmoov atom not found\n')).toBe('Ficheiro corrompido ou formato não suportado');
    expect(userMessageFrom(new Error('x'), 'linha 1\nerro final\n')).toBe('Falhou o processamento: erro final');
    expect(userMessageFrom(new Error('x'), '')).toBe('Falhou o processamento');
  });
});
