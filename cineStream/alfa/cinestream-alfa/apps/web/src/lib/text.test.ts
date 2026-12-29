import { describe, expect, it } from 'vitest';
import { parseLangs, safeNext, slugify } from './text';

describe('utilitários da web', () => {
  it('safeNext só aceita caminhos internos', () => {
    expect(safeNext('/studio/v/abc')).toBe('/studio/v/abc');
    expect(safeNext('//evil.example')).toBe('/studio');
    expect(safeNext('https://evil.example')).toBe('/studio');
    expect(safeNext(null)).toBe('/studio');
  });

  it('slugify remove acentos e símbolos', () => {
    expect(slugify('Escola Superior de Cinema & Artes')).toBe('escola-superior-de-cinema-artes');
    expect(slugify('  Ação!  ')).toBe('acao');
  });

  it('parseLangs separa por vírgula/espaço e remove repetidos', () => {
    expect(parseLangs('pt, en  pt-PT;pt')).toEqual(['pt', 'en', 'pt-PT']);
    expect(parseLangs('')).toEqual([]);
  });
});
