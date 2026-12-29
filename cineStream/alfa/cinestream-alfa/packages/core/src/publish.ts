import type { Credit, PublishField, PublishRequirements, Scope } from '@cs/contracts';

export type PublishInput = {
  title: string | null;
  credits: readonly Credit[];
  productionYear: number | null;
  scope: Scope | null;
  country: string | null;
  audioLangs: readonly string[];
};

/** Campos obrigatórios para um vídeo ser público (guia 01 §5). */
export function publishRequirements(input: PublishInput): PublishRequirements {
  const missing: PublishField[] = [];
  if (!input.title?.trim()) missing.push('title');
  if (!input.credits.some((c) => c.role === 'director' && c.name.trim())) missing.push('credits.director');
  if (input.productionYear == null) missing.push('productionYear');
  if (!input.scope) missing.push('scope');
  if (!input.country) missing.push('country');
  if (input.audioLangs.length === 0) missing.push('audioLangs');
  return { met: missing.length === 0, missing };
}
