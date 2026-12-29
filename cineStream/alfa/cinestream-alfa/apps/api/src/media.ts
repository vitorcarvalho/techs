import { sanitizeFilename } from '@cs/core';
import { mkdir, rename, rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';

/** Caminhos e URLs de media. Os clientes nunca os constroem; recebem-nos da API. */

const TUS_ID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function assertUuid(id: string): void {
  if (!UUID.test(id)) throw new Error(`identificador inválido: ${id}`);
}

export function uploadFilePath(mediaRoot: string, tusId: string): string {
  if (!TUS_ID.test(tusId)) throw new Error(`id de upload inválido: ${tusId}`);
  return join(mediaRoot, 'uploads', tusId);
}

/** Move o ficheiro do tusd para `originals/{assetId}/{nome}` e devolve o caminho relativo. */
export async function moveUploadToOriginal(
  mediaRoot: string,
  tusId: string,
  assetId: string,
  filename: string,
): Promise<string> {
  assertUuid(assetId);
  const rel = `originals/${assetId}/${sanitizeFilename(filename)}`;
  const src = uploadFilePath(mediaRoot, tusId);
  await mkdir(join(mediaRoot, 'originals', assetId), { recursive: true });
  await rename(src, join(mediaRoot, rel));
  await rm(`${src}.info`, { force: true });
  return rel;
}

export async function removeUpload(mediaRoot: string, tusId: string): Promise<void> {
  const src = uploadFilePath(mediaRoot, tusId);
  await rm(src, { force: true });
  await rm(`${src}.info`, { force: true });
}

export async function removeAssetFiles(mediaRoot: string, assetId: string): Promise<void> {
  assertUuid(assetId);
  await Promise.all([
    rm(join(mediaRoot, 'originals', assetId), { recursive: true, force: true }),
    rm(join(mediaRoot, 'hls', assetId), { recursive: true, force: true }),
    rm(join(mediaRoot, 'hls', `${assetId}.tmp`), { recursive: true, force: true }),
  ]);
}

export function manifestUrl(assetId: string): string {
  return `/media/hls/${assetId}/master.m3u8`;
}

export function originalUrl(originalPath: string): string {
  return `/media/${originalPath.split('/').map(encodeURIComponent).join('/')}`;
}

export function cardUrl(publicId: string, updatedAt: Date): string {
  return `/api/v1/assets/${publicId}/card.svg?v=${updatedAt.getTime()}`;
}

/** Caminho pedido ao Caddy → área e asset, ou `null` se não for um caminho válido. */
export function parseMediaUri(uri: string): { area: 'hls' | 'originals'; assetId: string } | null {
  const path = uri.split('?')[0];
  if (path.includes('..')) return null;
  const m = path.match(/^\/media\/(hls|originals)\/([0-9a-f-]{36})\/[^#]+$/);
  if (!m || !UUID.test(m[2])) return null;
  return { area: m[1] as 'hls' | 'originals', assetId: m[2] };
}

export async function diskUsage(mediaRoot: string): Promise<{ totalBytes: number; freeBytes: number } | null> {
  try {
    const s = await statfs(mediaRoot);
    return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch {
    return null;
  }
}
