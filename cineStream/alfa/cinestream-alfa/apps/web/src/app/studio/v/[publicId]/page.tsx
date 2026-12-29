'use client';

import { errorMessage, fieldErrors, formatBytes, pt } from '@cs/client';
import { useInstitutions, useStudioAsset, useStudioMutation } from '@cs/client/react';
import {
  CreditRole,
  Scope,
  type Credit,
  type OwnerRef,
  type PatchAssetRequest,
  type PublishField,
  type StudioAsset,
  type Visibility,
} from '@cs/contracts';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState, type DragEvent, type ReactNode } from 'react';
import { CapButton, ownerName, StatusTag, useCopyLink } from '../../../../components/common';
import { Player } from '../../../../components/player';
import { RequireLogin } from '../../../../components/require-login';
import { Dialog, EmptyState, ErrorState, Field, ProgressBar, SkeletonLines, useToast } from '../../../../components/ui';
import { useUploads } from '../../../../components/uploads';
import { parseLangs } from '../../../../lib/text';

/* ---------- Barra de estado (upload → processamento → pronto / falhou) ---------- */

function StatusBar({ a }: { a: StudioAsset }) {
  const { uploads, start } = useUploads();
  const toast = useToast();
  const copy = useCopyLink();
  const u = uploads[a.publicId];
  const [over, setOver] = useState(false);

  if (a.status === 'uploading') {
    if (u?.state === 'uploading') {
      const pct = Math.floor((u.sent / u.total) * 100);
      return (
        <div className="statusbar" role="status">
          <strong>A carregar {pct}%</strong> · {formatBytes(u.sent)} de {formatBytes(u.total)}
          <ProgressBar value={pct} label="Progresso do upload" />
          <p className="hint">
            Pode continuar a preencher os detalhes. Não feche este separador até terminar; no telemóvel ou tablet, mantenha esta app à
            frente. Se o upload parar, volte aqui e escolha o mesmo ficheiro: continua de onde ficou.
          </p>
        </div>
      );
    }
    const resume = (file: File | undefined) => {
      if (!file || !a.upload) return;
      if (a.technical.originalSizeBytes != null && file.size !== a.technical.originalSizeBytes) {
        toast('Este não é o mesmo ficheiro (tamanho diferente).', 'error');
        return;
      }
      void start(a.publicId, file, a.upload);
    };
    return (
      <div
        className={`statusbar dropzone${over ? ' active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          resume(e.dataTransfer.files[0]);
        }}
      >
        <p>
          <StatusTag status="uploading" /> {u?.state === 'error' ? `O upload falhou: ${u.error}` : 'Upload interrompido.'}
        </p>
        {a.upload ? (
          <label className="button secondary" style={{ display: 'inline-flex' }}>
            Escolher o mesmo ficheiro para continuar
            <input type="file" accept="video/*" hidden onChange={(e) => resume(e.target.files?.[0])} />
          </label>
        ) : (
          <p className="hint">Só quem gere o vídeo pode continuar o upload.</p>
        )}
        <p className="hint only-fine">Ou largue aqui {a.technical.originalFilename ?? 'o ficheiro original'}.</p>
        <p className="hint only-coarse">Escolha de novo {a.technical.originalFilename ?? 'o ficheiro original'} na galeria ou nos ficheiros.</p>
      </div>
    );
  }

  if (a.status === 'processing')
    return (
      <div className="statusbar" role="status">
        <strong>A processar{a.processingPct != null ? ` ${a.processingPct}%` : '…'}</strong>
        <ProgressBar value={a.processingPct} label="Progresso do processamento" />
      </div>
    );

  if (a.status === 'failed')
    return (
      <div className="statusbar" role="alert">
        <StatusTag status="failed" /> {a.errorMessage ?? pt.playback.failed}
      </div>
    );

  return (
    <div className="statusbar row" role="status">
      <StatusTag status="ready" />
      <span className="muted">Link: /v/{a.publicId}</span>
      <span className="spacer" />
      <button className="secondary" onClick={() => copy(`/v/${a.publicId}`)}>
        Copiar link
      </button>
      <Link href={`/v/${a.publicId}`} className="button secondary">
        Ver página
      </Link>
    </div>
  );
}

/* ---------- Formulário com autosave ---------- */

type Draft = {
  title: string;
  synopsis: string;
  scope: string;
  productionYear: string;
  institution: string; // id, '' ou '__other'
  institutionText: string;
  country: string;
  course: string;
  academicYear: string;
  supervisor: string;
  credits: Credit[];
  audioLangs: string;
  noDialogue: boolean;
  subtitleLangs: string;
};

function draftFrom(a: StudioAsset): Draft {
  return {
    title: a.title,
    synopsis: a.synopsis ?? '',
    scope: a.scope ?? '',
    productionYear: a.productionYear?.toString() ?? '',
    institution: a.institutionId ?? (a.institutionText ? '__other' : ''),
    institutionText: a.institutionText ?? '',
    country: a.country ?? '',
    course: a.course ?? '',
    academicYear: a.academicYear ?? '',
    supervisor: a.supervisor ?? '',
    credits: a.credits.length ? a.credits : [{ role: 'director', name: '' }],
    audioLangs: a.audioLangs.filter((l) => l !== 'zxx').join(', '),
    noDialogue: a.audioLangs.includes('zxx'),
    subtitleLangs: a.subtitleLangs.join(', '),
  };
}

const nullIfEmpty = (s: string) => (s.trim() ? s.trim() : null);

function DetailsForm({ a }: { a: StudioAsset }) {
  const institutions = useInstitutions();
  const [d, setD] = useState<Draft>(() => draftFrom(a));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const patch = useStudioMutation((api, body: PatchAssetRequest) => api.studio.patch(a.publicId, body));
  const editable = a.capabilities.edit.allowed;
  const missing = new Set<PublishField>(a.publishRequirements.missing);

  const save = async (body: PatchAssetRequest) => {
    const keys = Object.keys(body);
    try {
      await patch.mutateAsync(body);
      setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.some((key) => k === key || k.startsWith(`${key}.`)))));
      setSavedAt(Date.now());
    } catch (err) {
      const f = fieldErrors(err);
      setErrors((e) => ({ ...e, ...(Object.keys(f).length ? f : { [keys[0] ?? '_']: errorMessage(err) }) }));
    }
  };

  const errFor = (key: string) =>
    errors[key] ?? Object.entries(errors).find(([k]) => k.startsWith(`${key}.`))?.[1] ?? null;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const label = (text: string, field?: PublishField): ReactNode => (
    <>
      {text}
      {field && missing.has(field) && <span className="required-tag">obrigatório para Público</span>}
    </>
  );

  const text = (k: 'title' | 'course' | 'academicYear' | 'supervisor', title: string, field?: PublishField) => (
    <Field id={k} label={field && missing.has(field) ? `${title} (obrigatório para Público)` : title} error={errFor(k)}>
      <input
        id={k}
        value={d[k]}
        disabled={!editable}
        aria-invalid={!!errFor(k)}
        onChange={(e) => set(k, e.target.value)}
        onBlur={() => {
          const v = d[k].trim();
          const current = k === 'title' ? a.title : (a[k] ?? '');
          if (v !== current) void save(k === 'title' ? { title: v } : { [k]: nullIfEmpty(v) });
        }}
      />
    </Field>
  );

  const saveCredits = (credits: Credit[]) => void save({ credits: credits.filter((c) => c.name.trim()) });
  const saveAudio = (langs: string, noDialogue: boolean) =>
    void save({ audioLangs: noDialogue ? ['zxx', ...parseLangs(langs)] : parseLangs(langs) });

  return (
    <form onSubmit={(e) => e.preventDefault()} aria-labelledby="details-title">
      <div className="row">
        <h2 id="details-title" style={{ margin: 0 }}>
          Detalhes
        </h2>
        <span className="spacer" />
        <span aria-live="polite" className="saved">
          {patch.isPending ? 'A guardar…' : savedAt ? '✓ Guardado' : ''}
        </span>
      </div>
      {!editable && a.capabilities.edit.reason && <p className="hint">{pt.reason[a.capabilities.edit.reason]}</p>}

      {text('title', 'Título', 'title')}

      <Field id="synopsis" label="Sinopse" error={errFor('synopsis')}>
        <textarea
          id="synopsis"
          value={d.synopsis}
          disabled={!editable}
          onChange={(e) => set('synopsis', e.target.value)}
          onBlur={() => d.synopsis.trim() !== (a.synopsis ?? '') && void save({ synopsis: nullIfEmpty(d.synopsis) })}
        />
      </Field>

      <div className="row" style={{ alignItems: 'start' }}>
        <div style={{ flex: 1, minWidth: '10rem' }}>
          <label htmlFor="scope">{label('Âmbito', 'scope')}</label>
          <select
            id="scope"
            value={d.scope}
            disabled={!editable}
            aria-invalid={!!errFor('scope')}
            onChange={(e) => {
              set('scope', e.target.value);
              void save({ scope: (e.target.value || null) as PatchAssetRequest['scope'] });
            }}
          >
            <option value="">—</option>
            {Scope.options.map((s) => (
              <option key={s} value={s}>
                {pt.scope[s]}
              </option>
            ))}
          </select>
        </div>
        <div style={{ width: '8rem' }}>
          <label htmlFor="year">{label('Ano', 'productionYear')}</label>
          <input
            id="year"
            inputMode="numeric"
            pattern="[0-9]*"
            value={d.productionYear}
            disabled={!editable}
            aria-invalid={!!errFor('productionYear')}
            onChange={(e) => set('productionYear', e.target.value.replace(/\D/g, '').slice(0, 4))}
            onBlur={() => {
              const v = d.productionYear ? Number(d.productionYear) : null;
              if (v !== a.productionYear) void save({ productionYear: v });
            }}
          />
        </div>
        <div style={{ width: '6rem' }}>
          <label htmlFor="country">{label('País', 'country')}</label>
          <input
            id="country"
            maxLength={2}
            placeholder="PT"
            value={d.country}
            disabled={!editable}
            aria-invalid={!!errFor('country')}
            onChange={(e) => set('country', e.target.value.toUpperCase())}
            onBlur={() => d.country !== (a.country ?? '') && void save({ country: nullIfEmpty(d.country) })}
          />
        </div>
      </div>
      {(errFor('scope') || errFor('productionYear') || errFor('country')) && (
        <p className="field-error" role="alert">
          ⚠ {errFor('scope') ?? errFor('productionYear') ?? errFor('country')}
        </p>
      )}

      <fieldset>
        <legend>{label('Créditos', 'credits.director')}</legend>
        {d.credits.map((c, i) => (
          <div className="row" key={i} style={{ marginBottom: '0.5rem' }}>
            <label htmlFor={`credit-role-${i}`} className="visually-hidden">
              Função
            </label>
            <select
              id={`credit-role-${i}`}
              value={c.role}
              disabled={!editable}
              style={{ flex: '1 1 9rem', width: 'auto' }}
              onChange={(e) => {
                const credits = d.credits.map((x, j) => (j === i ? { ...x, role: e.target.value as Credit['role'] } : x));
                set('credits', credits);
                saveCredits(credits);
              }}
            >
              {CreditRole.options.map((r) => (
                <option key={r} value={r}>
                  {pt.creditRole[r]}
                </option>
              ))}
            </select>
            <label htmlFor={`credit-name-${i}`} className="visually-hidden">
              Nome
            </label>
            <input
              id={`credit-name-${i}`}
              placeholder="Nome"
              value={c.name}
              disabled={!editable}
              style={{ flex: '2 1 10rem', width: 'auto' }}
              onChange={(e) => set('credits', d.credits.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              onBlur={() => saveCredits(d.credits)}
            />
            <button
              type="button"
              className="secondary"
              disabled={!editable}
              aria-label={`Remover ${c.name || 'crédito'}`}
              onClick={() => {
                const credits = d.credits.filter((_, j) => j !== i);
                set('credits', credits);
                saveCredits(credits);
              }}
            >
              ✕
            </button>
          </div>
        ))}
        <button type="button" className="secondary" disabled={!editable} onClick={() => set('credits', [...d.credits, { role: 'cast', name: '' }])}>
          + Adicionar crédito
        </button>
        {errFor('credits') && <p className="field-error">⚠ {errFor('credits')}</p>}
      </fieldset>

      <fieldset>
        <legend>Idiomas</legend>
        <label htmlFor="audio-langs">{label('Áudio (ex.: pt, en)', 'audioLangs')}</label>
        <input
          id="audio-langs"
          value={d.audioLangs}
          disabled={!editable}
          aria-invalid={!!errFor('audioLangs')}
          onChange={(e) => set('audioLangs', e.target.value)}
          onBlur={() => saveAudio(d.audioLangs, d.noDialogue)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={d.noDialogue}
            disabled={!editable}
            onChange={(e) => {
              set('noDialogue', e.target.checked);
              saveAudio(d.audioLangs, e.target.checked);
            }}
          />
          Sem diálogos
        </label>
        <Field id="subtitle-langs" label="Legendas (ex.: pt, en)" error={errFor('subtitleLangs')}>
          <input
            id="subtitle-langs"
            value={d.subtitleLangs}
            disabled={!editable}
            onChange={(e) => set('subtitleLangs', e.target.value)}
            onBlur={() => void save({ subtitleLangs: parseLangs(d.subtitleLangs) })}
          />
        </Field>
        {errFor('audioLangs') && <p className="field-error">⚠ {errFor('audioLangs')}</p>}
      </fieldset>

      <fieldset>
        <legend>Escola</legend>
        <Field id="institution" label="Instituição" error={errFor('institutionId') ?? errFor('institutionText')}>
          <select
            id="institution"
            value={d.institution}
            disabled={!editable}
            onChange={(e) => {
              const v = e.target.value;
              set('institution', v);
              if (v !== '__other') void save({ institutionId: v || null, institutionText: null });
            }}
          >
            <option value="">—</option>
            {institutions.data?.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
            <option value="__other">Outra (escrever)</option>
          </select>
        </Field>
        {d.institution === '__other' && (
          <Field id="institution-text" label="Nome da instituição" error={null}>
            <input
              id="institution-text"
              value={d.institutionText}
              disabled={!editable}
              onChange={(e) => set('institutionText', e.target.value)}
              onBlur={() => void save({ institutionId: null, institutionText: nullIfEmpty(d.institutionText) })}
            />
          </Field>
        )}
        {text('course', 'Curso')}
        {text('academicYear', 'Ano lectivo (ex.: 2025/26)')}
        {text('supervisor', 'Orientação')}
      </fieldset>
    </form>
  );
}

/* ---------- Visibilidade ---------- */

function VisibilityPicker({ a }: { a: StudioAsset }) {
  const patch = useStudioMutation((api, visibility: Visibility) => api.studio.patch(a.publicId, { visibility }));
  const [error, setError] = useState<string | null>(null);
  const cap = a.capabilities.setVisibility;
  const reason = !cap.allowed && cap.reason ? pt.reason[cap.reason] : null;

  const choose = async (v: Visibility) => {
    setError(null);
    try {
      await patch.mutateAsync(v);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <fieldset>
      <legend>Visibilidade</legend>
      {(['private', 'unlisted', 'public'] as const).map((v) => {
        const enabled = cap.allowed && cap.options.includes(v);
        return (
          <label key={v} className="check">
            <input type="radio" name="visibility" checked={a.visibility === v} disabled={!enabled || patch.isPending} onChange={() => void choose(v)} />
            {pt.visibility[v]}
            <span className="hint" style={{ margin: 0 }}>
              {v === 'private' && '— só quem gere'}
              {v === 'unlisted' && '— quem tiver o link'}
              {v === 'public' && '— página inicial, pesquisa e portefólio'}
            </span>
          </label>
        );
      })}
      {reason && <p className="hint">{reason}</p>}
      {!a.publishRequirements.met && (
        <p className="hint">Para Público faltam: {a.publishRequirements.missing.map((f) => pt.publishField[f]).join(', ')}.</p>
      )}
      {error && (
        <p className="field-error" role="alert">
          ⚠ {error}
        </p>
      )}
    </fieldset>
  );
}

/* ---------- Transferência ---------- */

function TransferDialog({ a, onClose }: { a: StudioAsset; onClose: () => void }) {
  const toast = useToast();
  const [type, setType] = useState<OwnerRef['type']>('user');
  const [target, setTarget] = useState('');
  const [error, setError] = useState<unknown>(null);
  const transfer = useStudioMutation((api, to: OwnerRef) => api.studio.transfer(a.publicId, to));
  const f = fieldErrors(error);
  const fieldError = f['to.handle'] ?? f['to.slug'] ?? (error ? errorMessage(error) : null);

  const submit = async () => {
    setError(null);
    const value = target.trim().replace(/^@/, '').toLowerCase();
    const to: OwnerRef = type === 'user' ? { type: 'user', handle: value } : { type: 'org', slug: value };
    try {
      await transfer.mutateAsync(to);
      toast('Pedido de transferência enviado.');
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Dialog title="Transferir propriedade" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset>
          <legend>Para</legend>
          <label className="check">
            <input type="radio" name="to-type" checked={type === 'user'} onChange={() => setType('user')} />
            Uma pessoa (handle)
          </label>
          <label className="check">
            <input type="radio" name="to-type" checked={type === 'org'} onChange={() => setType('org')} />
            Uma organização (endereço curto)
          </label>
        </fieldset>
        <Field id="transfer-target" label={type === 'user' ? 'Handle' : 'Endereço curto'} error={fieldError}>
          <input
            id="transfer-target"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={type === 'user' ? '@handle' : 'escola-teste'}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            aria-invalid={!!fieldError}
          />
        </Field>
        <p className="panel" style={{ padding: '0.75rem', marginTop: '1rem' }}>
          <strong>Antes de confirmar:</strong> enquanto o pedido estiver pendente, este vídeo não pode ser visto por ninguém, nem por si. Se
          for aceite, deixa de o gerir e o vídeo fica privado para o novo dono. Se for recusado ou expirar em 14 dias, volta ao estado actual.
        </p>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button type="submit" disabled={!target.trim() || transfer.isPending}>
            {transfer.isPending ? 'A enviar…' : 'Enviar pedido'}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- Acções ---------- */

function Actions({ a }: { a: StudioAsset }) {
  const router = useRouter();
  const toast = useToast();
  const { cancel: cancelUpload } = useUploads();
  const [transferOpen, setTransferOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const retry = useStudioMutation((x, id: string) => x.studio.retry(id));
  const remove = useStudioMutation((x, id: string) => x.studio.remove(id));
  const cancelTransfer = useStudioMutation((x, id: string) => x.transfers.cancel(id));
  const caps = a.capabilities;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <section aria-labelledby="actions-title">
      <h2 id="actions-title">Acções</h2>
      {a.transfer && (
        <div className="statusbar">
          <span className="tag warn">⇄ Transferência pendente para {ownerName(a.transfer.to)}</span>
          <p className="hint">Expira a {new Date(a.transfer.expiresAt).toLocaleDateString('pt-PT')}.</p>
          <button className="secondary" onClick={() => run(() => cancelTransfer.mutateAsync(a.transfer!.id), 'Pedido cancelado.')}>
            Cancelar pedido
          </button>
        </div>
      )}
      <div className="actions">
        {caps.retry.allowed && (
          <CapButton cap={caps.retry} variant="primary" busy={retry.isPending} onClick={() => run(() => retry.mutateAsync(a.publicId), 'De volta à fila.')}>
            Tentar outra vez
          </CapButton>
        )}
        {a.media.originalUrl && caps.downloadOriginal.allowed ? (
          <a className="button secondary" href={a.media.originalUrl} download>
            Descarregar original
          </a>
        ) : (
          <CapButton cap={caps.downloadOriginal} onClick={() => {}}>
            Descarregar original
          </CapButton>
        )}
        <CapButton cap={caps.transfer} onClick={() => setTransferOpen(true)}>
          Transferir propriedade
        </CapButton>
        <CapButton cap={caps.delete} variant="danger" onClick={() => setConfirmDelete(true)}>
          Apagar
        </CapButton>
      </div>

      {transferOpen && <TransferDialog a={a} onClose={() => setTransferOpen(false)} />}
      {confirmDelete && (
        <Dialog title="Apagar vídeo?" onClose={() => setConfirmDelete(false)}>
          <p>“{a.title}” e todos os ficheiros (original e versões) são apagados. Não dá para desfazer.</p>
          <div className="row">
            <button
              className="danger"
              disabled={remove.isPending}
              onClick={async () => {
                try {
                  cancelUpload(a.publicId);
                  await remove.mutateAsync(a.publicId);
                  toast('Vídeo apagado.');
                  router.push('/studio');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              }}
            >
              Apagar definitivamente
            </button>
            <button className="secondary" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </button>
          </div>
        </Dialog>
      )}
      <p className="hint" style={{ marginTop: '1rem' }}>
        Ficheiro: {a.technical.originalFilename ?? '—'} · {formatBytes(a.technical.originalSizeBytes)}
        {a.technical.width && a.technical.height ? ` · ${a.technical.width}×${a.technical.height}` : ''}
      </p>
    </section>
  );
}

/* ---------- Página ---------- */

function Editor() {
  const { publicId } = useParams<{ publicId: string }>();
  const asset = useStudioAsset(publicId);

  if (asset.isPending) return <SkeletonLines lines={6} />;
  if (asset.isError) {
    if ((asset.error as { status?: number }).status === 404)
      return (
        <EmptyState title="Este vídeo não existe ou já não o gere.">
          <Link href="/studio" className="button">
            Voltar ao Studio
          </Link>
        </EmptyState>
      );
    return <ErrorState error={asset.error} onRetry={() => asset.refetch()} />;
  }
  const a = asset.data;

  return (
    <>
      <p>
        <Link href="/studio">← Studio</Link>
      </p>
      <h1>{a.title}</h1>
      <p className="muted">
        {pt.visibility[a.visibility]} · Dono: {a.owner.type === 'user' ? 'Eu' : ownerName(a.owner)}
      </p>
      <StatusBar a={a} />
      <div className="studio-layout">
        <div className="panel">
          <DetailsForm key={a.publicId} a={a} />
        </div>
        <div>
          {a.media.manifestUrl && <Player manifestUrl={a.media.manifestUrl} poster={a.media.cardUrl} title={a.title} />}
          <VisibilityPicker a={a} />
          <Actions a={a} />
        </div>
      </div>
    </>
  );
}

export default function StudioAssetPage() {
  return <RequireLogin>{() => <Editor />}</RequireLogin>;
}
