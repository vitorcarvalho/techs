'use client';

import { tusOptionsFrom } from '@cs/client';
import { invalidateStudio } from '@cs/client/react';
import type { UploadInstructions } from '@cs/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Upload } from 'tus-js-client';

/**
 * Uploads em curso, fora das páginas: navegar no Studio não interrompe um upload.
 * A configuração do tus vem da API (via `tusOptionsFrom`); aqui só há estado de ecrã.
 */
export type UploadState = { sent: number; total: number; state: 'uploading' | 'done' | 'error'; error?: string };

type Ctx = {
  uploads: Record<string, UploadState>;
  start: (publicId: string, file: File, upload: UploadInstructions) => Promise<void>;
  cancel: (publicId: string) => void;
};

const UploadsContext = createContext<Ctx | null>(null);

export function UploadsProvider({ children }: { children: ReactNode }) {
  const [uploads, setUploads] = useState<Record<string, UploadState>>({});
  const active = useRef(new Map<string, Upload>());
  const qc = useQueryClient();

  const set = useCallback((id: string, s: UploadState) => setUploads((u) => ({ ...u, [id]: s })), []);

  const start = useCallback(
    async (publicId: string, file: File, instructions: UploadInstructions) => {
      const opts = await tusOptionsFrom(instructions, { kind: 'cookie' });
      set(publicId, { sent: 0, total: file.size, state: 'uploading' });
      const upload = new Upload(file, {
        ...opts,
        onProgress: (sent, total) => set(publicId, { sent, total, state: 'uploading' }),
        onSuccess: () => {
          active.current.delete(publicId);
          set(publicId, { sent: file.size, total: file.size, state: 'done' });
          void invalidateStudio(qc);
        },
        onError: (err) => {
          active.current.delete(publicId);
          set(publicId, { sent: 0, total: file.size, state: 'error', error: err.message });
        },
      });
      active.current.set(publicId, upload);
      const previous = await upload.findPreviousUploads();
      if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    },
    [qc, set],
  );

  const cancel = useCallback((publicId: string) => {
    const u = active.current.get(publicId);
    if (u) void u.abort(true);
    active.current.delete(publicId);
  }, []);

  const anyActive = Object.values(uploads).some((u) => u.state === 'uploading');
  useScreenAwake(anyActive);
  useWarnBeforeLeaving(anyActive);

  const value = useMemo(() => ({ uploads, start, cancel }), [uploads, start, cancel]);
  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>;
}

type WakeLockSentinelLike = { release: () => Promise<void> };
type NavigatorWithWakeLock = Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } };

/**
 * Em telemóveis e tablets, o separador é suspenso quando o ecrã se apaga e o upload pára.
 * Enquanto houver uploads, pedimos ao browser para manter o ecrã ligado (onde a Wake Lock API existe).
 * O pedido cai quando o separador fica escondido; voltamos a pedi-lo quando volta a ser visível.
 */
function useScreenAwake(active: boolean) {
  useEffect(() => {
    const nav = navigator as NavigatorWithWakeLock;
    if (!active || !nav.wakeLock) return;
    let sentinel: WakeLockSentinelLike | null = null;
    const acquire = () => {
      if (document.visibilityState === 'visible')
        nav.wakeLock!.request('screen').then((s) => (sentinel = s), () => {});
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release().catch(() => {});
    };
  }, [active]);
}

/** Aviso do browser ao fechar ou recarregar o separador a meio de um upload. */
function useWarnBeforeLeaving(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active]);
}

export function useUploads(): Ctx {
  const ctx = useContext(UploadsContext);
  if (!ctx) throw new Error('useUploads fora de <UploadsProvider>');
  return ctx;
}
