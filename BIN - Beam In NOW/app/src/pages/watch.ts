import '../style.css';
import { loadBlocklist } from '../core/blocklist';
import { LiveChat, type ChatMessage } from '../core/chat';
import { applyWatchOnlyClass, isCellular, isMobileDevice, loadConfig, resolveIceServers, upgradeGoLiveLinks } from '../core/config';
import { cellRadiusKm, decodeGeohash } from '../core/geo';
import { ephemeralIdentity, shortName, viewerIdentity } from '../core/identity';
import { NostrClient } from '../core/nostr';
import { BROADCAST_TYPES, type StreamInfo } from '../core/protocol';
import { ViewerSession, type ViewerState } from '../core/viewer';
import { $, closeSheet, el, floatReactions, hydrateIcons, openSheet, registerServiceWorker, shareLink, timeAgo, toast } from '../ui';

/** Reaction state: the emoji follows the broadcast type, the total follows announcements plus live reactions. */
const reactions = { emoji: BROADCAST_TYPES.general.reaction, total: 0 };

function renderReactions(): void {
  $('#react-count').textContent = String(reactions.total);
}

const PREFS_KEY = 'bin.viewer.prefs';

interface Prefs {
  relay: boolean;
  hideIp: boolean;
}

const STATE_TEXT: Record<ViewerState, string> = {
  joining: 'Asking the broadcaster for a place in the stream…',
  waiting: 'Connecting to a peer…',
  connecting: 'Connecting to a peer…',
  playing: '',
  reconnecting: 'A relaying viewer left. Finding another peer…',
  full: 'Lots of viewers right now. Waiting for a free slot…',
  ended: 'This broadcast has ended.',
};

const CONNECT_GIVE_UP_MS = 30_000;

function reloadWatch(): void {
  location.reload();
}

function showMessage(text: string, spinner: boolean, refresh: boolean): void {
  const overlay = $('#overlay');
  overlay.hidden = !text;
  overlay.replaceChildren(
    el('div', { className: 'overlay-copy' }, [
      ...(spinner ? [el('div', { className: 'spinner' })] : []),
      el('p', { id: 'overlay-text', textContent: text }),
      ...(refresh
        ? [
            el('button', {
              className: 'btn btn-media',
              type: 'button',
              textContent: 'Refresh',
              onclick: reloadWatch,
            }),
          ]
        : []),
    ]),
  );
}

async function main(): Promise<void> {
  applyWatchOnlyClass();
  upgradeGoLiveLinks();
  registerServiceWorker();
  hydrateIcons();
  const [broadcaster, streamId] = location.hash.slice(1).split(':');
  if (!/^[0-9a-f]{64}$/.test(broadcaster ?? '') || !/^[0-9a-f]{8,64}$/.test(streamId ?? '')) {
    showMessage('This is not a valid broadcast link.', false, false);
    return;
  }
  const config = await loadConfig();
  const blocklist = await loadBlocklist(config.blocklistUrl);
  if (blocklist.isBlocked(broadcaster)) {
    showMessage('This site does not show this broadcast. Other mirrors may.', false, false);
    return;
  }

  const mobile = isMobileDevice();
  const cellular = isCellular();
  const prefs = loadPrefs(!mobile && !cellular);
  const { servers, hasTurn } = await resolveIceServers(config);
  const relayInput = $('#pref-relay') as HTMLInputElement;
  const hideIpInput = $('#pref-hide-ip') as HTMLInputElement;
  relayInput.checked = prefs.relay;
  hideIpInput.checked = prefs.hideIp && hasTurn;
  hideIpInput.disabled = !hasTurn;
  if (!hasTurn) $('#hide-ip-note').textContent = 'Not available on this site: it has no TURN relay.';
  const savePrefs = () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ relay: relayInput.checked, hideIp: hideIpInput.checked }));
    toast('Saved. Tap Reconnect to apply.');
  };
  relayInput.addEventListener('change', savePrefs);
  hideIpInput.addEventListener('change', savePrefs);

  const capacity = prefs.relay ? (mobile ? config.relayCapacity.mobile : config.relayCapacity.desktop) : 0;
  const video = $('#video') as HTMLVideoElement;
  let chat: LiveChat | null = null;
  const unmute = $('#unmute');

  let giveUp: ReturnType<typeof setTimeout> | null = null;
  const clearGiveUp = () => {
    if (giveUp) clearTimeout(giveUp);
    giveUp = null;
  };

  let session!: ViewerSession;
  session = new ViewerSession(
    config,
    viewerIdentity(),
    broadcaster,
    streamId,
    { capacity: cellular ? 0 : capacity, mobile, relayOnly: prefs.hideIp && hasTurn },
    servers,
    {
      onStream: (stream) => {
        if (video.srcObject !== stream) video.srcObject = stream;
        void video.play().catch(() => {});
        unmute.hidden = !video.muted;
      },
      onState: (state, detail) => {
        // The chat shares the session's relay pool, which closes right after this state.
        if (state === 'ended') {
          chat?.stop();
          unmute.hidden = true;
          clearGiveUp();
          showMessage(detail ?? STATE_TEXT.ended, false, false);
        } else if (state === 'playing') {
          clearGiveUp();
          showMessage('', false, false);
        } else {
          if (!giveUp) {
            giveUp = setTimeout(() => {
              session.stop();
              showMessage('Could not start the video. Tap Refresh to try again.', false, true);
            }, CONNECT_GIVE_UP_MS);
          }
          showMessage(detail ?? STATE_TEXT[state], true, true);
        }
        $('#live-pill').hidden = state !== 'playing';
        document.body.dataset.state = state;
      },
      onInfo: (info) => showInfo(info),
      onChildren: (n) => {
        $('#relaying').textContent = n ? `Sharing with ${n} ${n > 1 ? 'viewers' : 'viewer'}. Thank you.` : '';
      },
    },
  );
  await session.start();
  window.addEventListener('pagehide', () => session.stop());
  $('#reconnect').addEventListener('click', reloadWatch);

  unmute.addEventListener('click', () => {
    video.muted = false;
    void video.play().catch(() => {});
    unmute.hidden = true;
  });

  $('#more').addEventListener('click', () => openSheet($('#more-sheet')));
  chat = setupChat(config.relays, session, broadcaster, blocklist);
  $('#share').addEventListener('click', () => void shareLink(location.href, document.title.replace(/ · BIN$/, '')).catch(() => toast(location.href, 8000)));
}

function showInfo(info: StreamInfo): void {
  $('#title').textContent = info.title;
  document.title = `${info.title} · BIN`;
  $('#viewer-count').textContent = String(info.viewers);
  $('#started').textContent = `Live for ${timeAgo(info.startedAt)}`;
  const where = $('#where') as HTMLAnchorElement;
  if (info.geohash) {
    const c = decodeGeohash(info.geohash);
    const km = cellRadiusKm(info.geohash.length);
    where.hidden = false;
    where.href = `./#@${c.lat.toFixed(5)},${c.lon.toFixed(5)},${info.geohash.length >= 7 ? 16 : info.geohash.length >= 6 ? 14 : 12}`;
    where.textContent = `On the map, within ${km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`}`;
  } else {
    where.hidden = true;
  }
  $('#tags').textContent = info.tags.map((t) => `#${t}`).join(' ');
  $('#protected').hidden = !info.protectedMode;
  const type = BROADCAST_TYPES[info.type];
  reactions.emoji = type.reaction;
  reactions.total = Math.max(reactions.total, info.reactions);
  $('#react-emoji').textContent = type.reaction;
  $('#react').setAttribute('aria-label', `Send a ${type.reactionName}`);
  renderReactions();
}

function setupChat(relays: string[], session: ViewerSession, broadcaster: string, blocklist: Awaited<ReturnType<typeof loadBlocklist>>): LiveChat {
  // A separate throwaway key, so chat cannot be linked to this viewer's place in the tree.
  const chatClient = new NostrClient(relays, ephemeralIdentity(), session.client.pool);
  const chat = new LiveChat(chatClient, session.ref, (pk) => blocklist.isBlocked(pk));
  const log = $('#chat-log');
  const hearts = $('#hearts');
  chat.start({
    onMessage: (m) => appendChat(log, m, broadcaster),
    onHearts: (n) => {
      reactions.total += n;
      renderReactions();
      floatReactions(hearts, n, reactions.emoji);
    },
  });
  const input = $('#chat-input') as HTMLInputElement;
  ($('#chat-form') as HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    chat.send(input.value).then(
      () => (input.value = ''),
      (err: Error) => toast(err.message),
    );
  });
  $('#react').addEventListener('click', () => {
    chat.heart();
    floatReactions(hearts, 1, reactions.emoji);
  });
  const reportSheet = $('#report-sheet');
  $('#report').addEventListener('click', () => {
    closeSheet($('#more-sheet'));
    openSheet(reportSheet);
  });
  $('#report-send').addEventListener('click', () => {
    const reason = (document.querySelector<HTMLInputElement>('input[name=reason]:checked')?.value ?? 'other') as Parameters<LiveChat['report']>[1];
    const note = ($('#report-note') as HTMLTextAreaElement).value;
    closeSheet(reportSheet);
    chat.report(broadcaster, reason, note).then(
      () => toast('Report sent. Thank you.'),
      () => toast('Could not send the report.'),
    );
  });
  $('#mute-broadcaster').addEventListener('click', () => {
    blocklist.mute(broadcaster);
    toast('Hidden on this device.');
    session.stop();
    location.href = './';
  });
  return chat;
}

function appendChat(log: HTMLElement, m: ChatMessage, broadcaster: string): void {
  const host = m.pubkey === broadcaster;
  const line = el('li', { className: host ? 'host' : '' }, [el('b', { textContent: host ? 'Broadcaster' : shortName(m.pubkey) }), m.text]);
  const items = [...log.children] as HTMLElement[];
  const at = items.findIndex((n) => Number(n.dataset.at) > m.at);
  line.dataset.at = String(m.at);
  if (at < 0) log.append(line);
  else log.insertBefore(line, items[at]);
  while (log.children.length > 200) log.firstElementChild?.remove();
  log.scrollTop = log.scrollHeight;
}

function loadPrefs(defaultRelay: boolean): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    return { relay: saved?.relay ?? defaultRelay, hideIp: saved?.hideIp ?? false };
  } catch {
    return { relay: defaultRelay, hideIp: false };
  }
}

void main();
