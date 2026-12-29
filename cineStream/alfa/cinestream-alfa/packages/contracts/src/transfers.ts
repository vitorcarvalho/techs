import { z } from 'zod';
import { Capability } from './assets';
import { IsoDate, Owner, UserSummary, Uuid } from './common';

export const TransferItem = z.object({
  id: Uuid,
  asset: z.object({ publicId: z.string(), title: z.string(), cardUrl: z.string() }),
  from: Owner,
  to: Owner,
  requestedBy: UserSummary,
  createdAt: IsoDate,
  expiresAt: IsoDate,
  capabilities: z.object({ accept: Capability, reject: Capability, cancel: Capability }),
});
export type TransferItem = z.infer<typeof TransferItem>;

export const TransferInbox = z.object({
  incoming: z.array(TransferItem),
  outgoing: z.array(TransferItem),
});
export type TransferInbox = z.infer<typeof TransferInbox>;
