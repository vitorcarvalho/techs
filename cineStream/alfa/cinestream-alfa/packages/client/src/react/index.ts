import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { PublicAssetQuery } from '@cs/contracts';
import type { Api } from '../api';
import { studioPollInterval } from '../upload';

/** Hooks de dados (TanStack Query). Funcionam em React (web) e React Native. */

const ApiContext = createContext<Api | null>(null);

export function ApiProvider({ api, children }: { api: Api; children: ReactNode }) {
  return createElement(ApiContext.Provider, { value: api }, children);
}

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi fora de <ApiProvider>');
  return api;
}

export const keys = {
  me: ['me'] as const,
  assets: (q: PublicAssetQuery) => ['assets', q] as const,
  asset: (id: string) => ['asset', id] as const,
  studio: ['studio'] as const,
  studioAsset: (id: string) => ['studio', id] as const,
  transfers: ['transfers'] as const,
  org: (slug: string) => ['org', slug] as const,
  members: (slug: string) => ['org', slug, 'members'] as const,
  user: (handle: string) => ['user', handle] as const,
  institutions: (q: string) => ['institutions', q] as const,
  admin: ['admin'] as const,
};

/** Depois de qualquer alteração no Studio, refrescar o que pode ter mudado. */
export function invalidateStudio(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['studio'] }),
    qc.invalidateQueries({ queryKey: ['asset'] }),
    qc.invalidateQueries({ queryKey: ['assets'] }),
    qc.invalidateQueries({ queryKey: keys.transfers }),
    qc.invalidateQueries({ queryKey: keys.me }),
  ]);
}

export function useMe() {
  const api = useApi();
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api.auth.me();
      } catch (err) {
        if ((err as { status?: number }).status === 401) return null;
        throw err;
      }
    },
    staleTime: 30_000,
  });
}

export function usePublicAssets(query: PublicAssetQuery) {
  const api = useApi();
  return useQuery({ queryKey: keys.assets(query), queryFn: () => api.assets.list(query) });
}

export function useAsset(publicId: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.asset(publicId), queryFn: () => api.assets.get(publicId), retry: false });
}

export function useStudioAssets() {
  const api = useApi();
  return useQuery({
    queryKey: keys.studio,
    queryFn: () => api.studio.list(),
    refetchInterval: (q) => (q.state.data?.items.some((a) => studioPollInterval(a.status)) ? 5000 : false),
  });
}

export function useStudioAsset(publicId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.studioAsset(publicId),
    queryFn: () => api.studio.get(publicId),
    refetchInterval: (q) => studioPollInterval(q.state.data?.status),
    retry: false,
  });
}

export function useTransfers() {
  const api = useApi();
  return useQuery({ queryKey: keys.transfers, queryFn: () => api.transfers.inbox() });
}

export function useOrg(slug: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.org(slug), queryFn: () => api.orgs.get(slug), retry: false });
}

export function useOrgMembers(slug: string, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: keys.members(slug), queryFn: () => api.orgs.members(slug), enabled, retry: false });
}

export function useUserProfile(handle: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.user(handle), queryFn: () => api.users.profile(handle), retry: false });
}

export function useInstitutions(q = '') {
  const api = useApi();
  return useQuery({ queryKey: keys.institutions(q), queryFn: () => api.institutions.search(q), staleTime: 300_000 });
}

export function useAdminOverview() {
  const api = useApi();
  return useQuery({ queryKey: keys.admin, queryFn: () => api.admin.overview() });
}

/** Mutação genérica que refresca o Studio no fim. */
export function useStudioMutation<TArgs, TResult>(fn: (api: Api, args: TArgs) => Promise<TResult>) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: TArgs) => fn(api, args),
    onSuccess: () => invalidateStudio(qc),
  });
}
