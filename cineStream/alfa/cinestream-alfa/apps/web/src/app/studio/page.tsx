'use client';

import { errorMessage, formatDuration, pt } from '@cs/client';
import { useStudioAssets, useStudioMutation } from '@cs/client/react';
import { MAX_UPLOAD_BYTES, type CreateAssetRequest, type Me, type StudioAsset } from '@cs/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type DragEvent } from 'react';
import { CardImage } from '../../components/asset-grid';
import { formatDate, ownerName, StatusTag, useCopyLink } from '../../components/common';
import { RequireLogin } from '../../components/require-login';
import { EmptyState, ErrorState, ProgressBar, SkeletonLines, useToast } from '../../components/ui';
import { useUploads } from '../../components/uploads';

function Dropzone({ me }: { me: Me }) {
  const router = useRouter();
  const toast = useToast();
  const { start } = useUploads();
  const input = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const [publishAs, setPublishAs] = useState('user');
  const create = useStudioMutation((api, body: CreateAssetRequest) => api.studio.create(body));

  const handle = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      toast(pt.error.too_large, 'error');
      return;
    }
    const owner: CreateAssetRequest['owner'] = publishAs === 'user' ? { type: 'user' } : { type: 'org', slug: publishAs };
    try {
      const { asset, upload } = await create.mutateAsync({ filename: file.name, size: file.size, owner });
      void start(asset.publicId, file, upload);
      router.push(`/studio/v/${asset.publicId}`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setActive(false);
    void handle(e.dataTransfer.files[0]);
  };

  return (
    <section
      className={`dropzone${active ? ' active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={onDrop}
      aria-label="Carregar vídeo"
    >
      <p className="only-fine">Arraste um ficheiro de vídeo para aqui, ou</p>
      <p className="only-coarse">Escolha um vídeo da galeria ou dos ficheiros do dispositivo.</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        {me.publishAs.length > 1 && (
          <>
            <label htmlFor="publish-as" style={{ margin: 0 }}>
              Publicar como
            </label>
            <select id="publish-as" value={publishAs} onChange={(e) => setPublishAs(e.target.value)} style={{ width: 'auto' }}>
              {me.publishAs.map((o) =>
                o.type === 'user' ? (
                  <option key="user" value="user">
                    Eu ({o.displayName})
                  </option>
                ) : (
                  <option key={o.slug} value={o.slug}>
                    {o.name}
                  </option>
                ),
              )}
            </select>
          </>
        )}
        <button className="big" onClick={() => input.current?.click()} disabled={create.isPending}>
          {create.isPending ? 'A preparar…' : 'Carregar vídeo'}
        </button>
      </div>
      <input ref={input} type="file" accept="video/*" hidden onChange={(e) => void handle(e.target.files?.[0])} />
      <p className="hint">Os vídeos carregados ficam privados até escolher outra visibilidade. Máximo 20 GB.</p>
    </section>
  );
}

function StatusCell({ a }: { a: StudioAsset }) {
  const { uploads } = useUploads();
  const u = uploads[a.publicId];
  if (a.status === 'uploading' && u?.state === 'uploading') {
    const pct = Math.floor((u.sent / u.total) * 100);
    return (
      <>
        <StatusTag status="uploading" /> {pct}%
        <ProgressBar value={pct} label={`Upload de ${a.title}`} />
      </>
    );
  }
  if (a.status === 'uploading' && a.upload)
    return (
      <>
        <StatusTag status="uploading" />
        <div className="hint">Upload interrompido — abra o vídeo e escolha o mesmo ficheiro para continuar</div>
      </>
    );
  return <StatusTag status={a.status} pct={a.processingPct} />;
}

function AssetTable({ items }: { items: StudioAsset[] }) {
  const copy = useCopyLink();
  return (
    <div className="table-wrap">
      <table className="responsive">
        <caption className="visually-hidden">Os meus vídeos</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Cartão</span>
            </th>
            <th scope="col">Título</th>
            <th scope="col">Estado</th>
            <th scope="col">Visibilidade</th>
            <th scope="col">Dono</th>
            <th scope="col">Data</th>
            <th scope="col">Duração</th>
            <th scope="col">
              <span className="visually-hidden">Acções</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.publicId}>
              <td className="cell-image">
                <CardImage src={a.status === 'ready' ? a.media.cardUrl : null} />
              </td>
              <td className="cell-title">
                <Link href={`/studio/v/${a.publicId}`}>{a.title}</Link>
                {a.transfer && (
                  <div>
                    <span className="tag warn">⇄ Transferência pendente</span>
                  </div>
                )}
              </td>
              <td data-label="Estado">
                <StatusCell a={a} />
              </td>
              <td data-label="Visibilidade">{pt.visibility[a.visibility]}</td>
              <td data-label="Dono">{a.owner.type === 'user' ? 'Eu' : ownerName(a.owner)}</td>
              <td data-label="Data">{formatDate(a.createdAt)}</td>
              <td data-label="Duração">{formatDuration(a.technical.durationMs)}</td>
              <td className="cell-actions">
                <div className="actions">
                  <Link href={`/studio/v/${a.publicId}`} className="button secondary">
                    Editar
                  </Link>
                  {a.status === 'ready' && a.visibility !== 'private' && !a.transfer && (
                    <button className="secondary" onClick={() => copy(`/v/${a.publicId}`)}>
                      Copiar link
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Studio({ me }: { me: Me }) {
  const assets = useStudioAssets();
  return (
    <>
      <h1>Studio</h1>
      <Dropzone me={me} />
      <h2>Os meus vídeos</h2>
      {assets.isPending ? (
        <SkeletonLines lines={4} />
      ) : assets.isError ? (
        <ErrorState error={assets.error} onRetry={() => assets.refetch()} />
      ) : assets.data.items.length === 0 ? (
        <EmptyState title="Ainda não carregou nenhum vídeo.">
          <p className="muted">Comece pela zona acima.</p>
        </EmptyState>
      ) : (
        <AssetTable items={assets.data.items} />
      )}
    </>
  );
}

export default function StudioPage() {
  return <RequireLogin>{(me) => <Studio me={me} />}</RequireLogin>;
}
