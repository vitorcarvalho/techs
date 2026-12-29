import type {
  AssetStatus,
  CapabilityReason,
  CreditRole,
  ErrorCode,
  OrgRole,
  PublishField,
  Scope,
  Visibility,
} from '@cs/contracts';

/** Textos em português (PT). A API devolve códigos; o texto vive aqui, partilhado com a app móvel. */
export const pt = {
  status: {
    uploading: 'A carregar',
    processing: 'A processar',
    ready: 'Pronto',
    failed: 'Falhou',
  } satisfies Record<AssetStatus, string>,
  visibility: {
    private: 'Privado',
    unlisted: 'Não listado',
    public: 'Público',
  } satisfies Record<Visibility, string>,
  scope: {
    exercise: 'Exercício',
    short: 'Curta-metragem',
    final_project: 'Projecto final',
    documentary: 'Documentário',
    animation: 'Animação',
    music_video: 'Videoclipe',
    experimental: 'Experimental',
    other: 'Outro',
  } satisfies Record<Scope, string>,
  creditRole: {
    director: 'Realização',
    cast: 'Elenco',
    writer: 'Argumento',
    producer: 'Produção',
    cinematography: 'Direcção de fotografia',
    editor: 'Montagem',
    sound: 'Som',
    music: 'Música',
    other: 'Outra',
  } satisfies Record<CreditRole, string>,
  orgRole: {
    owner: 'Owner',
    admin: 'Admin',
    member: 'Membro',
  } satisfies Record<OrgRole, string>,
  reason: {
    not_manager: 'Só quem gere o vídeo',
    transfer_pending: 'Transferência pendente',
    not_ready: 'Ainda não está pronto',
    not_failed: 'Só para vídeos que falharam',
    no_original: 'Original indisponível',
  } satisfies Record<CapabilityReason, string>,
  publishField: {
    title: 'Título',
    'credits.director': 'Realização',
    productionYear: 'Ano',
    scope: 'Âmbito',
    country: 'País',
    audioLangs: 'Idioma de áudio',
  } satisfies Record<PublishField, string>,
  error: {
    bad_request: 'Pedido inválido.',
    validation_failed: 'Verifique os campos assinalados.',
    unauthenticated: 'Precisa de entrar.',
    invalid_credentials: 'Email ou palavra-passe errados.',
    forbidden: 'Não tem permissão para isto.',
    origin_mismatch: 'Pedido recusado por segurança. Recarregue a página.',
    not_found: 'Não encontrado.',
    email_taken: 'Este email já está registado.',
    handle_taken: 'Este handle já está a ser usado.',
    slug_taken: 'Este endereço já está a ser usado.',
    last_owner: 'A organização tem de ter pelo menos um owner.',
    transfer_pending: 'Há uma transferência pendente para este vídeo.',
    transfer_exists: 'Já existe um pedido de transferência pendente.',
    transfer_to_self: 'O destino já é o dono do vídeo.',
    transfer_expired: 'O pedido expirou.',
    publish_requirements_missing: 'Faltam campos obrigatórios para publicar.',
    not_failed: 'Este vídeo não falhou.',
    too_large: 'O ficheiro é maior do que 20 GB.',
    internal: 'Erro no servidor. Tente outra vez.',
    network: 'Sem ligação ao servidor.',
  } satisfies Record<ErrorCode | 'network', string>,
  field: {
    handle_format: '3 a 30 caracteres: letras minúsculas, números, - ou _.',
    slug_format: '3 a 40 caracteres: letras minúsculas, números ou -.',
    country_format: 'Código de 2 letras, por exemplo PT.',
    lang_format: 'Código de idioma, por exemplo pt, pt-PT ou en.',
    password_short: 'Pelo menos 8 caracteres.',
    invalid: 'Valor inválido.',
    required: 'Obrigatório.',
  },
  playback: {
    unavailable: 'Este vídeo está temporariamente indisponível.',
    processing: 'A processar…',
    failed: 'O processamento falhou.',
  },
};

export type Messages = typeof pt;

/** Mensagem para um erro vindo do cliente HTTP (ou qualquer erro). */
export function errorMessage(err: unknown, messages: Messages = pt): string {
  const code = (err as { code?: string })?.code;
  if (code && code in messages.error) return messages.error[code as keyof Messages['error']];
  return messages.error.internal;
}

const takenField: Partial<Record<string, string>> = {
  email_taken: 'email',
  handle_taken: 'handle',
  slug_taken: 'slug',
};

/**
 * Erros por campo, prontos a mostrar junto de cada input. As chaves são os caminhos da API
 * (`handle`, `org.slug`, `credits.0.name`); conflitos (`email_taken`…) também aparecem no campo certo.
 */
export function fieldErrors(err: unknown, messages: Messages = pt): Record<string, string> {
  const e = err as { code?: string; fields?: Record<string, string> };
  const out: Record<string, string> = {};
  for (const [path, raw] of Object.entries(e?.fields ?? {})) {
    const known = raw in messages.field ? messages.field[raw as keyof Messages['field']] : null;
    const short = path.endsWith('password') && /8/.test(raw) ? messages.field.password_short : null;
    out[path] = known ?? short ?? messages.field.invalid;
  }
  const taken = e?.code ? takenField[e.code] : undefined;
  if (taken && e.code) out[taken] = messages.error[e.code as keyof Messages['error']];
  return out;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return '—';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}
