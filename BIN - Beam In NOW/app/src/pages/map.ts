import '../style.css';
import type * as Leaflet from 'leaflet';
import { loadBlocklist } from '../core/blocklist';
import { canBroadcast, applyWatchOnlyClass, loadConfig, upgradeGoLiveLinks, type AppConfig } from '../core/config';
import { decodeGeohash } from '../core/geo';
import { ephemeralIdentity } from '../core/identity';
import { NostrClient } from '../core/nostr';
import { APP_TAG, BROADCAST_TYPES, isLive, KIND_LIVE, mergeAnnouncement, parseAnnouncement, type StreamInfo } from '../core/protocol';
import { $, el, registerServiceWorker, timeAgo } from '../ui';

const VIEW_KEY = 'bin.map.view';

interface MapApi {
  sync(streams: StreamInfo[]): void;
}

async function main(): Promise<void> {
  applyWatchOnlyClass();
  upgradeGoLiveLinks();
  registerServiceWorker();
  const config = await loadConfig();
  const blocklist = await loadBlocklist(config.blocklistUrl);
  const client = new NostrClient(config.relays, ephemeralIdentity());
  const streams = new Map<string, StreamInfo>();
  const filter = $('#tag-filter') as HTMLInputElement;
  let mapApi: MapApi | null = null;
  let queued = false;

  const visible = () => {
    const q = filter.value.trim().toLowerCase().replace(/^#/, '');
    return [...streams.values()]
      .filter((s) => isLive(s) && !blocklist.isBlocked(s.pubkey))
      .filter((s) => !q || s.tags.some((t) => t.includes(q)) || s.title.toLowerCase().includes(q))
      .sort((a, b) => b.viewers - a.viewers || b.startedAt - a.startedAt);
  };

  const render = () => {
    queued = false;
    const live = visible();
    $('#live-count').textContent = String(live.length);
    renderList(live);
    mapApi?.sync(live);
  };
  const queue = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(render);
    }
  };

  // Discovery starts before the map loads, so the list fills as fast as the relays answer.
  let eose = false;
  client.subscribe(
    { kinds: [KIND_LIVE], '#t': [APP_TAG], since: Math.floor(Date.now() / 1000) - 6 * 3600 },
    (event) => {
      const info = parseAnnouncement(event);
      if (info && mergeAnnouncement(streams, info)) queue();
    },
    () => {
      eose = true;
      queue();
    },
  );
  setTimeout(() => {
    eose = true;
    queue();
  }, 6000);
  filter.addEventListener('input', queue);
  setInterval(render, 15_000);
  setInterval(() => showRelays(client), 4000);
  setTimeout(() => showRelays(client), 1200);

  function renderList(live: StreamInfo[]): void {
    const list = $('#stream-list');
    if (!live.length) {
      list.replaceChildren(
        el('li', { className: 'empty-state' }, [
          el('span', { textContent: eose ? 'Nobody is live right now.' : 'Looking for live broadcasts…' }),
          ...(eose && canBroadcast()
            ? [el('a', { className: 'btn btn-primary', href: 'broadcast.html', textContent: 'Be the first: go live' })]
            : eose
              ? [el('span', { textContent: 'Open this site on a phone to go live.' })]
              : []),
        ]),
      );
      return;
    }
    list.replaceChildren(
      ...live.map((s) =>
        el('li', {}, [
          el('a', { className: 'stream-card', href: watchHref(s) }, [
            el('span', { className: 'pulse' }),
            el('strong', { textContent: s.title }),
            el('span', {
              className: 'subtle',
              textContent: [typeLabel(s), `${s.viewers} watching`, timeAgo(s.startedAt), s.tags.length ? s.tags.map((t) => `#${t}`).join(' ') : '', s.geohash ? '' : 'not on map']
                .filter(Boolean)
                .join(' · '),
            }),
          ]),
        ]),
      ),
    );
  }

  render();
  const loadMap = () => void createMap(config).then((api) => {
    mapApi = api;
    render();
  });
  // Load Leaflet after first paint, so the page is usable before the map arrives.
  if ('requestIdleCallback' in window) requestIdleCallback(loadMap, { timeout: 1500 });
  else setTimeout(loadMap, 200);
}

async function createMap(config: AppConfig): Promise<MapApi> {
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  const container = $('#map');
  container.replaceChildren();
  const linked = /^#@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d{1,2})$/.exec(location.hash);
  const saved = linked
    ? { lat: Number(linked[1]), lng: Number(linked[2]), zoom: Number(linked[3]) }
    : (JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null') as { lat: number; lng: number; zoom: number } | null);
  const map = L.map(container, { worldCopyJump: true, zoomControl: false }).setView(saved ? [saved.lat, saved.lng] : [30, 0], saved?.zoom ?? 2);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer(config.tiles.url, { attribution: config.tiles.attribution, maxZoom: 18 }).addTo(map);
  map.on('moveend', () => {
    const c = map.getCenter();
    localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }));
  });
  const icon = L.divIcon({ className: '', html: '<div class="live-marker"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
  const markers = new Map<string, Leaflet.Marker>();

  return {
    sync(live) {
      const keep = new Set<string>();
      for (const s of live) {
        if (!s.geohash) continue;
        const key = `${s.pubkey}:${s.id}`;
        keep.add(key);
        const { lat, lon } = decodeGeohash(s.geohash);
        let marker = markers.get(key);
        if (!marker) {
          marker = L.marker([lat, lon], { icon, title: s.title, alt: s.title }).addTo(map);
          markers.set(key, marker);
        } else {
          marker.setLatLng([lat, lon]);
        }
        marker.bindPopup(popup(s));
      }
      for (const [key, m] of markers) {
        if (!keep.has(key)) {
          m.remove();
          markers.delete(key);
        }
      }
    },
  };
}

function watchHref(s: StreamInfo): string {
  return `watch.html#${s.pubkey}:${s.id}`;
}

function popup(s: StreamInfo): HTMLElement {
  return el('div', { className: 'map-popup' }, [
    el('strong', { textContent: s.title }),
    el('span', { className: 'subtle', textContent: `${typeLabel(s)} · ${s.viewers} watching · live for ${timeAgo(s.startedAt)}` }),
    el('a', { href: watchHref(s), className: 'btn btn-primary', textContent: 'Watch live' }),
  ]);
}

function typeLabel(s: StreamInfo): string {
  const t = BROADCAST_TYPES[s.type];
  return `${t.reaction} ${t.label}`;
}

function showRelays(client: NostrClient): void {
  const status = client.relayStatus();
  const up = status.filter((s) => s.connected).length;
  const box = $('#relay-status');
  box.textContent = up === 0 ? 'Offline' : `${up}/${status.length} relays`;
  box.className = up === 0 ? 'chip bad' : up < status.length ? 'chip warn' : 'chip ok';
  box.title = status.map((s) => `${s.connected ? 'connected' : 'offline'}  ${s.url}`).join('\n');
}

void main();
