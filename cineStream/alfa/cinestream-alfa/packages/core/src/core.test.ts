import { describe, expect, it } from 'vitest';
import {
  addableRoles,
  assignableRoles,
  canDecideTransfer,
  canDownloadOriginal,
  canManage,
  canPlay,
  canRemoveMember,
  canSeeInStudio,
  capabilitiesFor,
  escapeXml,
  isListed,
  newPublicId,
  publishRequirements,
  renderCardSvg,
  sanitizeFilename,
  titleFromFilename,
  wrapTitle,
  type AssetForRules,
  type Viewer,
} from './index';

const ORG = 'org-1';
const student: Viewer = { userId: 'u-student', isRoot: false, roles: {} };
const orgAdmin: Viewer = { userId: 'u-admin', isRoot: false, roles: { [ORG]: 'admin' } };
const orgMember: Viewer = { userId: 'u-member', isRoot: false, roles: { [ORG]: 'member' } };
const root: Viewer = { userId: 'u-root', isRoot: true, roles: {} };

const base: AssetForRules = {
  ownerUserId: 'u-student',
  ownerOrgId: null,
  status: 'ready',
  visibility: 'private',
  transferPending: false,
  originalPath: 'originals/x/a.mov',
};
const orgAsset: AssetForRules = { ...base, ownerUserId: null, ownerOrgId: ORG };

describe('permissões', () => {
  it('o dono pessoa gere; outros não', () => {
    expect(canManage(base, student)).toBe(true);
    expect(canManage(base, orgAdmin)).toBe(false);
    expect(canManage(base, null)).toBe(false);
  });

  it('admin da organização gere; member só vê', () => {
    expect(canManage(orgAsset, orgAdmin)).toBe(true);
    expect(canManage(orgAsset, orgMember)).toBe(false);
    expect(canSeeInStudio(orgAsset, orgMember)).toBe(true);
    expect(canPlay(orgAsset, orgMember)).toBe(true);
  });

  it('root vê no Studio mas não toca privados de outros', () => {
    expect(canSeeInStudio(base, root)).toBe(true);
    expect(canManage(base, root)).toBe(false);
    expect(canPlay(base, root)).toBe(false);
  });

  it('não listado toca para qualquer um, mas não é listado', () => {
    const a = { ...base, visibility: 'unlisted' as const };
    expect(canPlay(a, null)).toBe(true);
    expect(isListed(a)).toBe(false);
  });

  it('transferência pendente bloqueia tudo, incluindo o dono', () => {
    const a = { ...base, visibility: 'public' as const, transferPending: true };
    expect(canPlay(a, student)).toBe(false);
    expect(isListed(a)).toBe(false);
    expect(canDownloadOriginal(a, student)).toBe(false);
    expect(canSeeInStudio(a, student)).toBe(true);
  });

  it('só toca quando ready', () => {
    expect(canPlay({ ...base, visibility: 'public', status: 'processing' }, null)).toBe(false);
  });

  it('decidir transferência: pessoa destino ou owner/admin da org destino', () => {
    expect(canDecideTransfer({ toUserId: 'u-student', toOrgId: null, status: 'pending' }, student)).toBe(true);
    expect(canDecideTransfer({ toUserId: null, toOrgId: ORG, status: 'pending' }, orgAdmin)).toBe(true);
    expect(canDecideTransfer({ toUserId: null, toOrgId: ORG, status: 'pending' }, orgMember)).toBe(false);
    expect(canDecideTransfer({ toUserId: null, toOrgId: ORG, status: 'accepted' }, orgAdmin)).toBe(false);
  });
});

describe('capacidades', () => {
  it('dono com vídeo pronto pode tudo menos retry', () => {
    const c = capabilitiesFor(base, student);
    expect(c.edit.allowed && c.transfer.allowed && c.delete.allowed && c.downloadOriginal.allowed).toBe(true);
    expect(c.retry).toEqual({ allowed: false, reason: 'not_failed' });
    expect(c.setVisibility.options).toEqual(['private', 'unlisted', 'public']);
  });

  it('transferência pendente desactiva com motivo', () => {
    const c = capabilitiesFor({ ...base, transferPending: true }, student);
    expect(c.edit).toEqual({ allowed: false, reason: 'transfer_pending' });
    expect(c.downloadOriginal.reason).toBe('transfer_pending');
    expect(c.setVisibility.options).toEqual([]);
  });

  it('member da org não gere', () => {
    expect(capabilitiesFor(orgAsset, orgMember).edit.reason).toBe('not_manager');
  });

  it('sem original não descarrega', () => {
    expect(capabilitiesFor({ ...base, originalPath: null }, student).downloadOriginal.reason).toBe('no_original');
  });
});

describe('requisitos para público', () => {
  it('lista o que falta', () => {
    const r = publishRequirements({ title: 'X', credits: [], productionYear: null, scope: null, country: null, audioLangs: [] });
    expect(r.met).toBe(false);
    expect(r.missing).toEqual(['credits.director', 'productionYear', 'scope', 'country', 'audioLangs']);
  });

  it('completo passa (zxx conta como idioma)', () => {
    const r = publishRequirements({
      title: 'X',
      credits: [{ role: 'director', name: 'Ana' }],
      productionYear: 2026,
      scope: 'short',
      country: 'PT',
      audioLangs: ['zxx'],
    });
    expect(r).toEqual({ met: true, missing: [] });
  });
});

describe('membros', () => {
  it('admin não mexe em owners nem cria owners', () => {
    expect(addableRoles('admin')).toEqual(['admin', 'member']);
    expect(assignableRoles('admin', 'owner', 2)).toEqual([]);
    expect(canRemoveMember('admin', 'owner', 2)).toBe(false);
  });

  it('nunca fica sem owner', () => {
    expect(canRemoveMember('owner', 'owner', 1)).toBe(false);
    expect(assignableRoles('owner', 'owner', 1)).toEqual([]);
    expect(canRemoveMember('owner', 'owner', 2)).toBe(true);
  });

  it('member não gere membros', () => {
    expect(addableRoles('member')).toEqual([]);
  });
});

describe('ids, nomes e cartão', () => {
  it('publicId tem 11 caracteres base62', () => {
    for (let i = 0; i < 50; i++) expect(newPublicId()).toMatch(/^[0-9A-Za-z]{11}$/);
  });

  it('saneia nomes de ficheiro', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('Curta Final — versão 3.mov')).toBe('Curta_Final___versao_3.mov');
    expect(sanitizeFilename('...')).toBe('original');
  });

  it('título a partir do ficheiro', () => {
    expect(titleFromFilename('curta_final_v3.mov')).toBe('curta final v3');
  });

  it('escapa XML no cartão', () => {
    expect(escapeXml(`<a & "b">`)).toBe('&lt;a &amp; &quot;b&quot;&gt;');
    const svg = renderCardSvg({
      publicId: 'aaaaaaaaaaa',
      title: '<script>alert(1)</script>',
      scope: 'short',
      durationMs: 761_000,
      directors: ['Ana & Rui'],
      productionYear: 2026,
      institution: 'ESTC',
      country: 'PT',
    });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('CURTA-METRAGEM · 12:41');
    expect(svg).toContain('Ana &amp; Rui');
  });

  it('título longo fica em duas linhas com reticências', () => {
    const lines = wrapTitle('O Último Eléctrico para Belém numa noite muito longa de inverno', 28, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    expect(lines.every((l) => l.length <= 28)).toBe(true);
  });
});
