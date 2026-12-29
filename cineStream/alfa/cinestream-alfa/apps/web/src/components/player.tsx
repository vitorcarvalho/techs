'use client';

import { useEffect, useRef, useState } from 'react';

/** Player HLS: nativo no Safari/iOS, hls.js nos restantes. Usa o `manifestUrl` vindo da API. */
/** Sem autoplay nem som automático (init §26.2); controlos nativos do browser são acessíveis por teclado. */
export function Player({ manifestUrl, poster, title }: { manifestUrl: string; poster?: string; title: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    setFailed(false);
    let destroy = () => {};
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = manifestUrl;
    } else {
      void import('hls.js').then(({ default: Hls }) => {
        if (!Hls.isSupported()) {
          setFailed(true);
          return;
        }
        const hls = new Hls({
          xhrSetup: (xhr) => {
            xhr.withCredentials = true;
          },
        });
        hls.loadSource(manifestUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) setFailed(true);
        });
        destroy = () => hls.destroy();
      });
    }
    return () => destroy();
  }, [manifestUrl, attempt]);

  return (
    <div className="player">
      <video ref={ref} controls playsInline preload="metadata" poster={poster} aria-label={`Vídeo: ${title}`} />
      {failed && (
        <p className="error" role="alert">
          Não foi possível reproduzir.{' '}
          <button className="secondary" onClick={() => setAttempt((a) => a + 1)}>
            Tentar outra vez
          </button>
        </p>
      )}
    </div>
  );
}
