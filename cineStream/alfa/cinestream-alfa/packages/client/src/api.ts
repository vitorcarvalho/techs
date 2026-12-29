import {
  AdminOverview,
  AssetCardPage,
  AssetDetail,
  AuthResponse,
  CreateAssetResponse,
  InstitutionList,
  Me,
  OrgMemberList,
  OrgPublic,
  StudioAsset,
  StudioAssetList,
  TransferInbox,
  UserProfile,
  type CreateAssetRequest,
  type CreateOrgRequest,
  type LoginRequest,
  type OrgRole,
  type OwnerRef,
  type PatchAssetRequest,
  type PublicAssetQuery,
  type SignupRequest,
} from '@cs/contracts';
import type { Http } from './http';

const enc = encodeURIComponent;

/** Todas as chamadas à API. Igual na web e na app móvel. */
export function createApi(http: Http) {
  const r = http.request;
  return {
    auth: {
      signup: (body: SignupRequest) => r('POST', '/api/v1/auth/signup', { body, schema: AuthResponse }),
      login: (body: LoginRequest) => r('POST', '/api/v1/auth/login', { body, schema: AuthResponse }),
      logout: () => r<void>('POST', '/api/v1/auth/logout', { body: {} }),
      me: () => r('GET', '/api/v1/me', { schema: Me }),
    },
    institutions: {
      search: (q?: string) => r('GET', '/api/v1/institutions', { query: { q }, schema: InstitutionList }),
    },
    orgs: {
      create: (body: CreateOrgRequest) => r('POST', '/api/v1/orgs', { body, schema: OrgPublic }),
      get: (slug: string) => r('GET', `/api/v1/orgs/${enc(slug)}`, { schema: OrgPublic }),
      members: (slug: string) => r('GET', `/api/v1/orgs/${enc(slug)}/members`, { schema: OrgMemberList }),
      addMember: (slug: string, handle: string, role: OrgRole) =>
        r<void>('POST', `/api/v1/orgs/${enc(slug)}/members`, { body: { handle, role } }),
      setRole: (slug: string, handle: string, role: OrgRole) =>
        r<void>('PATCH', `/api/v1/orgs/${enc(slug)}/members/${enc(handle)}`, { body: { role } }),
      removeMember: (slug: string, handle: string) => r<void>('DELETE', `/api/v1/orgs/${enc(slug)}/members/${enc(handle)}`),
    },
    users: {
      profile: (handle: string) => r('GET', `/api/v1/users/${enc(handle)}`, { schema: UserProfile }),
    },
    assets: {
      list: (query: PublicAssetQuery = {}) => r('GET', '/api/v1/assets', { query, schema: AssetCardPage }),
      get: (publicId: string) => r('GET', `/api/v1/assets/${enc(publicId)}`, { schema: AssetDetail }),
    },
    studio: {
      create: (body: CreateAssetRequest) => r('POST', '/api/v1/studio/assets', { body, schema: CreateAssetResponse }),
      list: () => r('GET', '/api/v1/studio/assets', { schema: StudioAssetList }),
      get: (publicId: string) => r('GET', `/api/v1/studio/assets/${enc(publicId)}`, { schema: StudioAsset }),
      patch: (publicId: string, body: PatchAssetRequest) =>
        r('PATCH', `/api/v1/studio/assets/${enc(publicId)}`, { body, schema: StudioAsset }),
      retry: (publicId: string) => r('POST', `/api/v1/studio/assets/${enc(publicId)}/retry`, { body: {}, schema: StudioAsset }),
      remove: (publicId: string) => r<void>('DELETE', `/api/v1/studio/assets/${enc(publicId)}`),
      transfer: (publicId: string, to: OwnerRef) =>
        r('POST', `/api/v1/studio/assets/${enc(publicId)}/transfer`, { body: { to }, schema: StudioAsset }),
    },
    transfers: {
      inbox: () => r('GET', '/api/v1/studio/transfers', { schema: TransferInbox }),
      accept: (id: string) => r<void>('POST', `/api/v1/studio/transfers/${enc(id)}/accept`, { body: {} }),
      reject: (id: string) => r<void>('POST', `/api/v1/studio/transfers/${enc(id)}/reject`, { body: {} }),
      cancel: (id: string) => r<void>('POST', `/api/v1/studio/transfers/${enc(id)}/cancel`, { body: {} }),
    },
    admin: {
      overview: () => r('GET', '/api/v1/admin/overview', { schema: AdminOverview }),
      resetPassword: (handle: string, password: string) =>
        r<void>('POST', `/api/v1/admin/users/${enc(handle)}/password`, { body: { password } }),
    },
  };
}

export type Api = ReturnType<typeof createApi>;
