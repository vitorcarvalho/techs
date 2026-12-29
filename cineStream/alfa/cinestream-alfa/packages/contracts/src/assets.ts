import { z } from 'zod';
import {
  AssetStatus,
  Country,
  Credit,
  IsoDate,
  Lang,
  Owner,
  OwnerRef,
  Scope,
  Uuid,
  Visibility,
  page,
} from './common';

export const CapabilityReason = z.enum([
  'not_manager',
  'transfer_pending',
  'not_ready',
  'not_failed',
  'no_original',
]);
export type CapabilityReason = z.infer<typeof CapabilityReason>;

export const Capability = z.object({ allowed: z.boolean(), reason: CapabilityReason.optional() });
export type Capability = z.infer<typeof Capability>;

export const Capabilities = z.object({
  edit: Capability,
  setVisibility: Capability.extend({ options: z.array(Visibility) }),
  transfer: Capability,
  downloadOriginal: Capability,
  delete: Capability,
  retry: Capability,
});
export type Capabilities = z.infer<typeof Capabilities>;

export const PublishField = z.enum([
  'title',
  'credits.director',
  'productionYear',
  'scope',
  'country',
  'audioLangs',
]);
export type PublishField = z.infer<typeof PublishField>;

export const PublishRequirements = z.object({
  met: z.boolean(),
  missing: z.array(PublishField),
});
export type PublishRequirements = z.infer<typeof PublishRequirements>;

export const PlaybackState = z.enum(['playable', 'processing', 'failed', 'unavailable']);
export type PlaybackState = z.infer<typeof PlaybackState>;

export const MediaLinks = z.object({
  manifestUrl: z.string().nullable(),
  cardUrl: z.string(),
  originalUrl: z.string().nullable(),
});
export type MediaLinks = z.infer<typeof MediaLinks>;

/** Item de grelha pública (página inicial, pesquisa, portefólios). */
export const AssetCard = z.object({
  publicId: z.string(),
  title: z.string(),
  directors: z.array(z.string()),
  productionYear: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  institution: z.string().nullable(),
  country: z.string().nullable(),
  scope: Scope.nullable(),
  owner: Owner,
  cardUrl: z.string(),
});
export type AssetCard = z.infer<typeof AssetCard>;

export const AssetCardPage = page(AssetCard);
export type AssetCardPage = z.infer<typeof AssetCardPage>;

const WorkMetadata = {
  synopsis: z.string().nullable(),
  credits: z.array(Credit),
  audioLangs: z.array(z.string()),
  subtitleLangs: z.array(z.string()),
  course: z.string().nullable(),
  academicYear: z.string().nullable(),
  supervisor: z.string().nullable(),
};

/** `GET /api/v1/assets/{publicId}` — página pública do vídeo. */
export const AssetDetail = AssetCard.extend({
  ...WorkMetadata,
  playback: z.object({ state: PlaybackState }),
  media: MediaLinks,
  /** Presente só para quem vê o vídeo no Studio. */
  capabilities: Capabilities.nullable(),
});
export type AssetDetail = z.infer<typeof AssetDetail>;

export const PendingTransferInfo = z.object({
  id: Uuid,
  to: Owner,
  expiresAt: IsoDate,
});

export const UploadInstructions = z.object({
  endpoint: z.string(),
  chunkSize: z.number().int(),
  metadata: z.object({ assetId: Uuid, filename: z.string() }),
});
export type UploadInstructions = z.infer<typeof UploadInstructions>;

/** Vídeo no Studio: tudo o que o formulário e a lista precisam. */
export const StudioAsset = z.object({
  publicId: z.string(),
  title: z.string(),
  scope: Scope.nullable(),
  productionYear: z.number().int().nullable(),
  institutionId: z.string().nullable(),
  institutionText: z.string().nullable(),
  institution: z.string().nullable(),
  country: z.string().nullable(),
  ...WorkMetadata,
  status: AssetStatus,
  visibility: Visibility,
  owner: Owner,
  transfer: PendingTransferInfo.nullable(),
  processingPct: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  technical: z.object({
    durationMs: z.number().int().nullable(),
    width: z.number().int().nullable(),
    height: z.number().int().nullable(),
    originalFilename: z.string().nullable(),
    originalSizeBytes: z.number().nullable(),
  }),
  createdAt: IsoDate,
  readyAt: IsoDate.nullable(),
  capabilities: Capabilities,
  publishRequirements: PublishRequirements,
  media: MediaLinks,
  /** Presente enquanto o upload não terminou e quem pede pode carregar (retomar). */
  upload: UploadInstructions.nullable(),
});
export type StudioAsset = z.infer<typeof StudioAsset>;

export const StudioAssetList = z.object({ items: z.array(StudioAsset) });
export type StudioAssetList = z.infer<typeof StudioAssetList>;

export const MAX_UPLOAD_BYTES = 20 * 1024 ** 3;

export const CreateAssetRequest = z.object({
  filename: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  owner: z.discriminatedUnion('type', [
    z.object({ type: z.literal('user') }),
    z.object({ type: z.literal('org'), slug: z.string() }),
  ]),
});
export type CreateAssetRequest = z.infer<typeof CreateAssetRequest>;

export const CreateAssetResponse = z.object({ asset: StudioAsset, upload: UploadInstructions });
export type CreateAssetResponse = z.infer<typeof CreateAssetResponse>;

const optText = (max: number) => z.string().trim().max(max).nullable().optional();

export const PatchAssetRequest = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    synopsis: optText(5000),
    scope: Scope.nullable().optional(),
    productionYear: z.number().int().min(1888).max(2100).nullable().optional(),
    institutionId: Uuid.nullable().optional(),
    institutionText: optText(200),
    country: Country.nullable().optional(),
    course: optText(200),
    academicYear: optText(20),
    supervisor: optText(200),
    credits: z.array(Credit).max(100).optional(),
    audioLangs: z.array(Lang).max(20).optional(),
    subtitleLangs: z.array(Lang).max(20).optional(),
    visibility: Visibility.optional(),
  })
  .strict();
export type PatchAssetRequest = z.infer<typeof PatchAssetRequest>;

export const PublicAssetQuery = z.object({
  q: z.string().trim().max(200).optional(),
  institution: Uuid.optional(),
  country: Country.optional(),
  lang: Lang.optional(),
  scope: Scope.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type PublicAssetQuery = z.infer<typeof PublicAssetQuery>;

export const TransferRequest = z.object({ to: OwnerRef });
export type TransferRequest = z.infer<typeof TransferRequest>;
