'use client';

import { createApi, createHttp } from '@cs/client';
import { ApiProvider } from '@cs/client/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from '../components/ui';
import { UploadsProvider } from '../components/uploads';

/** A web usa o cookie de sessão (mesmo host que a API). A app móvel usará `kind: 'bearer'`. */
const api = createApi(createHttp({ baseUrl: '', auth: { kind: 'cookie' } }));

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider api={api}>
        <ToastProvider>
          <UploadsProvider>{children}</UploadsProvider>
        </ToastProvider>
      </ApiProvider>
    </QueryClientProvider>
  );
}
