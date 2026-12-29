import type { UploadInstructions } from '@cs/contracts';
import type { AuthTransport } from './http';

/**
 * Opções para `tus-js-client` (web e React Native) a partir das instruções devolvidas pela API.
 * O cliente não sabe onde fica o servidor de upload nem que metadados ele espera.
 */
export async function tusOptionsFrom(
  upload: UploadInstructions,
  auth: AuthTransport,
  baseUrl = '',
): Promise<{
  endpoint: string;
  chunkSize: number;
  retryDelays: number[];
  metadata: Record<string, string>;
  headers: Record<string, string>;
  storeFingerprintForResuming: boolean;
  removeFingerprintOnSuccess: boolean;
}> {
  const headers: Record<string, string> = {};
  if (auth.kind === 'bearer') {
    const token = await auth.getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  return {
    endpoint: `${baseUrl}${upload.endpoint}`,
    chunkSize: upload.chunkSize,
    retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
    metadata: { ...upload.metadata },
    headers,
    storeFingerprintForResuming: true,
    removeFingerprintOnSuccess: true,
  };
}

/** Intervalo de polling recomendado para um vídeo no Studio, ou `false` para parar. */
export function studioPollInterval(status: string | undefined): number | false {
  return status === 'uploading' || status === 'processing' ? 3000 : false;
}
