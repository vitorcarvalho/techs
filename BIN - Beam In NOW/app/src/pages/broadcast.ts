import '../style.css';
import { BroadcastSession, captureCamera, type BroadcastSettings } from '../core/broadcaster';
import { LiveChat } from '../core/chat';
import { applyWatchOnlyClass, canBroadcast, isInsecureHttp, isMobileDevice, loadConfig, resolveIceServers, toHttpsHref, type AppConfig } from '../core/config';
import { fuzzLocation } from '../core/geo';
import { ephemeralIdentity, shortName, wipeLocalData } from '../core/identity';
import { describeProblem, watchLocation, type Fix, type LocationError } from '../core/location';
import { BROADCAST_TYPES, splitTitle, type BroadcastType } from '../core/protocol';
import { $, closeSheet, el, floatReactions, formatDuration, hydrateIcons, openSheet, registerServiceWorker, shareLink, toast } from '../ui';

type Facing = 'user' | 'environment';

interface Prefs {
  onMap: boolean;
  precision: number;
  lowBandwidth: boolean;
}

const PREFS_KEY = 'bin.broadcast.prefs';

function loadPrefs(config: AppConfig): Prefs {
  const defaults: Prefs = { onMap: true, precision: config.locationPrecision, lowBandwidth: false };
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return defaults;
  }
}

async function main(): Promise<void> {
  applyWatchOnlyClass();
  registerServiceWorker();
  hydrateIcons();
  if (isInsecureHttp()) {
    const href = toHttpsHref();
    const goHttps = el('a', { className: 'btn btn-primary', href, textContent: 'Open over HTTPS' });
    goHttps.addEventListener('click', (event) => {
      event.preventDefault();
      location.replace(href);
    });
    $('#cam-message').hidden = false;
    $('#cam-message').replaceChildren(
      el('div', { className: 'overlay-copy' }, [
        el('p', { textContent: 'This browser cannot use the camera. Open the page over HTTPS in a current browser.' }),
        goHttps,
      ]),
    );
    $('#setup-controls').hidden = true;
    $('#loc-chip').hidden = true;
    $('#shield-chip').hidden = true;
    return;
  }
  if (!canBroadcast()) {
    $('#cam-message').hidden = false;
    $('#cam-message').replaceChildren(
      el('div', { className: 'overlay-copy' }, [
        el('p', { textContent: 'Broadcasting is for phones. Open this same address on a phone to go live.' }),
        el('a', { className: 'btn btn-primary', href: './', textContent: 'Back to the map' }),
      ]),
    );
    $('#setup-controls').hidden = true;
    $('#loc-chip').hidden = true;
    $('#shield-chip').hidden = true;
    return;
  }
  const config = await loadConfig();
  const ice = resolveIceServers(config);
  const mobile = isMobileDevice();
  const params = new URLSearchParams(location.search);
  const prefs = loadPrefs(config);
  const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

  const preview = $('#preview') as HTMLVideoElement;
  const goLive = $('#go-live') as HTMLButtonElement;
  const camMessage = $('#cam-message');
  const errorBox = $('#error');
  const optionsSheet = $('#options-sheet');

  const cameraParam = params.get('camera');
  let facing: Facing = cameraParam === 'back' ? 'environment' : cameraParam === 'front' ? 'user' : mobile ? 'environment' : 'user';
  let stream: MediaStream | null = null;
  let fix: Fix | null = null;
  let locError: LocationError | null = null;
  let session: BroadcastSession | null = null;
  let stopWatch: (() => void) | null = null;

  const showError = (message: string, action?: { label: string; run: () => void }) => {
    errorBox.replaceChildren(message);
    if (action) {
      const b = el('button', { className: 'link-btn on-media', type: 'button', textContent: action.label });
      b.addEventListener('click', () => {
        errorBox.hidden = true;
        action.run();
      });
      errorBox.append(' ', b);
    }
    errorBox.hidden = false;
  };

  // Camera
  const profile = () => (prefs.lowBandwidth ? config.video.low : config.video.normal);
  const startCamera = async () => {
    camMessage.hidden = false;
    camMessage.replaceChildren(el('div', {}, [el('div', { className: 'spinner' }), el('p', { textContent: 'Starting camera…' })]));
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    goLive.disabled = true;
    try {
      stream = await captureCamera(profile(), facing);
      preview.srcObject = stream;
      preview.classList.toggle('mirror', facing === 'user');
      camMessage.hidden = true;
      goLive.disabled = false;
    } catch (err) {
      const denied = (err as Error).name === 'NotAllowedError';
      const needsHttps = isInsecureHttp();
      const href = toHttpsHref();
      const action = needsHttps
        ? el('a', { className: 'btn btn-primary', href, textContent: 'Open over HTTPS' })
        : el('button', { className: 'btn btn-primary', type: 'button', textContent: 'Try again' });
      if (needsHttps) {
        action.addEventListener('click', (event) => {
          event.preventDefault();
          location.replace(href);
        });
      } else {
        action.addEventListener('click', () => void startCamera());
      }
      camMessage.replaceChildren(
        el('div', { className: 'overlay-copy' }, [
          el('p', {
            textContent: denied
              ? 'BIN needs the camera and microphone to broadcast. Allow them in your browser or phone settings.'
              : needsHttps
                ? 'This browser cannot use the camera. Open the page over HTTPS in a current browser.'
                : `Camera unavailable: ${(err as Error).message}`,
          }),
          action,
        ]),
      );
    }
  };

  const flip = async () => {
    facing = facing === 'user' ? 'environment' : 'user';
    if (!session) return startCamera();
    // Phones often refuse a second camera while one is open, so release the old one first.
    session.stream.getVideoTracks().forEach((t) => t.stop());
    try {
      const next = await captureCamera(profile(), facing);
      session.replaceSource(next);
      preview.srcObject = next;
      preview.classList.toggle('mirror', facing === 'user');
    } catch (err) {
      showError(`Could not switch camera: ${(err as Error).message}`);
    }
  };
  $('#flip').addEventListener('click', () => void flip());
  $('#flip-live').addEventListener('click', () => void flip());

  // Location
  const geohash = () => (prefs.onMap && fix ? fuzzLocation(fix.lat, fix.lon, prefs.precision).geohash : null);
  const locChip = $('#loc-chip');
  const renderLocation = () => {
    const label = locChip.querySelector('span')!;
    locChip.classList.remove('warn', 'bad');
    if (!prefs.onMap) label.textContent = 'Not on map';
    else if (fix) label.textContent = `On map ±${Math.round(fix.accuracy)} m`;
    else if (locError) {
      label.textContent = locError.problem === 'imprecise' ? 'Location too rough' : 'No location';
      locChip.classList.add('bad');
    } else label.textContent = 'Locating…';
    $('#precision-field').hidden = !prefs.onMap;
    session?.updateLocation(geohash());
  };
  const startLocation = () => {
    stopWatch?.();
    stopWatch = null;
    if (!prefs.onMap) return renderLocation();
    stopWatch = watchLocation(
      (f) => {
        fix = f;
        locError = null;
        renderLocation();
      },
      (err) => {
        // Keep the last good fix through a single rough reading.
        if (err.problem === 'imprecise' && fix && Date.now() - fix.at < 120_000) return;
        if (err.problem !== 'imprecise') fix = null;
        locError = err;
        renderLocation();
      },
      config.maxLocationErrorM,
    );
    renderLocation();
  };
  locChip.addEventListener('click', () => openSheet(optionsSheet));

  const waitForFix = (ms: number) =>
    new Promise<void>((resolve) => {
      const started = Date.now();
      const tick = () => (fix || locError?.problem === 'denied' || Date.now() - started > ms ? resolve() : setTimeout(tick, 250));
      tick();
    });

  // Options sheet
  const onMap = $('#on-map') as HTMLInputElement;
  const protectedInput = $('#protected-mode') as HTMLInputElement;
  const low = $('#low-bandwidth') as HTMLInputElement;
  onMap.checked = prefs.onMap;
  low.checked = prefs.lowBandwidth;
  const precisionInput = document.querySelector<HTMLInputElement>(`input[name=precision][value="${prefs.precision}"]`);
  if (precisionInput) precisionInput.checked = true;
  $('#options').addEventListener('click', () => openSheet(optionsSheet));

  onMap.addEventListener('change', () => {
    prefs.onMap = onMap.checked;
    savePrefs();
    startLocation();
  });
  document.querySelectorAll<HTMLInputElement>('input[name=precision]').forEach((r) =>
    r.addEventListener('change', () => {
      prefs.precision = Number(r.value);
      savePrefs();
      renderLocation();
    }),
  );
  low.addEventListener('change', () => {
    prefs.lowBandwidth = low.checked;
    savePrefs();
    void startCamera();
  });

  const shieldChip = $('#shield-chip');
  const renderShield = () => {
    shieldChip.querySelector('span')!.textContent = protectedInput.checked ? 'Protected' : 'IP visible';
    shieldChip.classList.toggle('bad', !protectedInput.checked);
  };
  protectedInput.addEventListener('change', renderShield);
  shieldChip.addEventListener('click', () => openSheet(optionsSheet));

  void startCamera();
  startLocation();

  const { servers, hasTurn } = await ice;
  protectedInput.checked = hasTurn;
  protectedInput.disabled = !hasTurn;
  $('#protected-note').textContent = hasTurn
    ? 'Viewers connect through a relay and never see your IP address.'
    : 'Not available on this site: it has no TURN relay. The first viewers can see your IP address.';
  renderShield();

  const unprotectedSheet = $('#unprotected-sheet');
  let acceptedUnprotected = false;
  const confirmUnprotected = () =>
    new Promise<boolean>((resolve) => {
      $('#unprotected-text').textContent = hasTurn
        ? 'Protected mode is off. The first viewers can see your IP address, which can identify you. A trusted VPN reduces the risk.'
        : 'This site has no TURN relay, so protected mode is not available. The first viewers can see your IP address. A trusted VPN reduces the risk.';
      openSheet(unprotectedSheet);
      $('#unprotected-go').onclick = () => {
        closeSheet(unprotectedSheet);
        acceptedUnprotected = true;
        resolve(true);
      };
      unprotectedSheet.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
        closeSheet(unprotectedSheet);
        resolve(false);
      };
    });

  const typeSheet = $('#type-sheet');
  let chosenType: BroadcastType | null = null;
  const askType = () =>
    new Promise<BroadcastType | null>((resolve) => {
      const grid = $('#type-grid');
      grid.replaceChildren(
        ...(Object.entries(BROADCAST_TYPES) as [BroadcastType, (typeof BROADCAST_TYPES)[BroadcastType]][]).map(([type, info]) => {
          const option = el('button', { className: 'type-option', type: 'button' }, [
            el('span', { className: 'reaction-emoji', textContent: info.reaction }),
            el('b', { textContent: info.label }),
            el('small', { textContent: info.hint }),
          ]);
          option.dataset.type = type;
          option.addEventListener('click', () => {
            closeSheet(typeSheet);
            resolve(type);
          });
          return option;
        }),
      );
      openSheet(typeSheet);
      typeSheet.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
        closeSheet(typeSheet);
        resolve(null);
      };
    });

  goLive.addEventListener('click', async () => {
    if (!stream || session) return;
    errorBox.hidden = true;
    // A retry (for example "Go live without the map") keeps the type already chosen.
    const type = chosenType ?? (await askType());
    if (!type) return;
    chosenType = type;
    const protectedMode = protectedInput.checked && hasTurn;
    if (!protectedMode && !acceptedUnprotected && !(await confirmUnprotected())) return;

    if (prefs.onMap && !fix) {
      goLive.disabled = true;
      goLive.textContent = 'Locating…';
      await waitForFix(12_000);
      goLive.textContent = 'Go live';
      goLive.disabled = false;
      if (!fix) {
        showError(locError?.message ?? describeProblem('timeout', null), {
          label: 'Go live without the map',
          run: () => {
            onMap.checked = false;
            onMap.dispatchEvent(new Event('change'));
            goLive.click();
          },
        });
        return;
      }
    }

    const { title, tags } = splitTitle(($('#title') as HTMLInputElement).value);
    const testCapacity = Number(params.get('bcap'));
    const settings: BroadcastSettings = {
      title,
      summary: '',
      tags,
      geohash: geohash(),
      protectedMode,
      lowBandwidth: prefs.lowBandwidth,
      capacity: testCapacity > 0 ? testCapacity : mobile ? config.broadcasterCapacity.mobile : config.broadcasterCapacity.desktop,
      facingMode: facing,
      type,
    };
    const identity = ephemeralIdentity();
    goLive.disabled = true;
    goLive.textContent = 'Starting…';
    const live = new BroadcastSession(config, identity, stream, settings, servers, {
      onViewers: (n) => ($('#viewer-count').textContent = String(n)),
      onReactions: (n) => ($('#reaction-count').textContent = String(n)),
      onStatus: (m) => toast(m),
      onError: (m) => showError(m),
    });
    try {
      await live.start();
    } catch (err) {
      goLive.disabled = false;
      goLive.textContent = 'Go live';
      showError(`Could not reach the network: ${(err as Error).message}`);
      return;
    }
    session = live;
    enterLive(live, identity.pubkey, title, type);
  });

  function enterLive(live: BroadcastSession, me: string, title: string, type: BroadcastType): void {
    const reaction = BROADCAST_TYPES[type];
    document.body.dataset.state = 'live';
    $('#setup-controls').hidden = true;
    $('#live-controls').hidden = false;
    $('#live-pill').hidden = false;
    $('#timer').hidden = false;
    $('#viewers').hidden = false;
    $('#reactions').hidden = false;
    $('#reactions').title = `${reaction.reactionName} reactions`;
    $('#reaction-emoji').textContent = reaction.reaction;
    $('#close').hidden = true;
    for (const input of [protectedInput, low]) input.disabled = true;

    const timer = setInterval(() => ($('#timer').textContent = formatDuration(Date.now() / 1000 - live.startedAtSeconds)), 1000);
    const chat = new LiveChat(live.client, live.ref);
    const log = $('#chat');
    const hearts = $('#hearts');
    chat.start(
      {
        onMessage: (m) => {
          log.append(el('li', {}, [el('b', { textContent: m.pubkey === me ? 'you' : shortName(m.pubkey) }), m.text]));
          while (log.children.length > 40) log.firstElementChild?.remove();
          log.scrollTop = log.scrollHeight;
        },
        onHearts: (n) => {
          live.addReactions(n);
          floatReactions(hearts, n, reaction.reaction);
        },
      },
      30,
    );
    ($('#chat-form') as HTMLFormElement).addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#chat-input') as HTMLInputElement;
      chat.send(input.value).then(
        () => (input.value = ''),
        (err: Error) => toast(err.message),
      );
    });
    $('#share').addEventListener('click', () => void shareLink(live.watchUrl, title).catch(() => toast(live.watchUrl, 8000)));

    const endSheet = $('#end-sheet');
    $('#end').addEventListener('click', () => openSheet(endSheet));
    const warnLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warnLeave);
    window.addEventListener('pagehide', () => void live.stop());

    const finish = async (wipe: boolean) => {
      closeSheet(endSheet);
      window.removeEventListener('beforeunload', warnLeave);
      clearInterval(timer);
      chat.stop();
      stopWatch?.();
      const duration = Date.now() / 1000 - live.startedAtSeconds;
      await live.stop();
      if (wipe) {
        wipeLocalData();
        location.replace('./');
        return;
      }
      document.body.dataset.state = 'ended';
      $('#live-pill').hidden = true;
      $('#live-controls').hidden = true;
      $('#close').hidden = false;
      preview.srcObject = null;
      $('#ended-summary').textContent = `${formatDuration(duration)} live · up to ${live.peak} ${live.peak === 1 ? 'viewer' : 'viewers'} · ${live.reactions} ${reaction.reaction}`;
      openSheet($('#ended-sheet'));
    };
    $('#end-confirm').addEventListener('click', () => void finish(false));
    $('#end-erase').addEventListener('click', () => void finish(true));
    $('#again').addEventListener('click', () => location.reload());
  }
}

void main();
