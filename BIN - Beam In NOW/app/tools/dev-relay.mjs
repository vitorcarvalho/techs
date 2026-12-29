#!/usr/bin/env node
// Minimal in-memory Nostr relay (NIP-01) for local development and tests.
// It does not verify signatures and keeps nothing on disk. Do not expose it
// to the internet: use strfry for a real relay (see ../../server/).
import { WebSocketServer } from 'ws';

const port = Number(process.env.PORT ?? 7777);
const events = [];
const wss = new WebSocketServer({ port });

const isEphemeral = (k) => k >= 20000 && k < 30000;
const isAddressable = (k) => k >= 30000 && k < 40000;
const dTag = (e) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';

function matches(f, e) {
  if (f.ids && !f.ids.includes(e.id)) return false;
  if (f.authors && !f.authors.includes(e.pubkey)) return false;
  if (f.kinds && !f.kinds.includes(e.kind)) return false;
  if (f.since && e.created_at < f.since) return false;
  if (f.until && e.created_at > f.until) return false;
  for (const [key, values] of Object.entries(f)) {
    if (key[0] !== '#' || !Array.isArray(values)) continue;
    const name = key.slice(1);
    if (!e.tags.some((t) => t[0] === name && values.includes(t[1]))) return false;
  }
  return true;
}

wss.on('connection', (ws) => {
  const subs = new Map();
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const [type, ...rest] = msg;
    if (type === 'EVENT') {
      const e = rest[0];
      ws.send(JSON.stringify(['OK', e.id, true, '']));
      if (!isEphemeral(e.kind)) {
        if (isAddressable(e.kind)) {
          const i = events.findIndex((x) => x.kind === e.kind && x.pubkey === e.pubkey && dTag(x) === dTag(e));
          if (i >= 0) {
            if (events[i].created_at > e.created_at) return;
            events.splice(i, 1);
          }
        }
        events.push(e);
        if (events.length > 10000) events.shift();
      }
      for (const client of wss.clients) {
        for (const [id, filters] of client.subs ?? []) {
          if (filters.some((f) => matches(f, e))) client.send(JSON.stringify(['EVENT', id, e]));
        }
      }
    } else if (type === 'REQ') {
      const [id, ...filters] = rest;
      subs.set(id, filters);
      ws.subs = subs;
      for (const f of filters) {
        const hits = events.filter((e) => matches(f, e)).sort((a, b) => b.created_at - a.created_at);
        for (const e of hits.slice(0, f.limit ?? 500).reverse()) ws.send(JSON.stringify(['EVENT', id, e]));
      }
      ws.send(JSON.stringify(['EOSE', id]));
    } else if (type === 'CLOSE') {
      subs.delete(rest[0]);
    }
  });
});

console.log(`dev relay listening on ws://localhost:${port}`);
