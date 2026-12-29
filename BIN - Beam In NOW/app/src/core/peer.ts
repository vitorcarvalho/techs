// WebRTC helpers. Signaling goes through Nostr relays, where every message
// costs a round trip, so offers carry all ICE candidates at once instead of
// trickling them one by one.

export interface PeerOptions {
  iceServers: RTCIceServer[];
  /** Relay-only ICE hides this device's IP address from the other peer. */
  relayOnly: boolean;
}

export function createPeer(opts: PeerOptions): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: opts.iceServers,
    iceTransportPolicy: opts.relayOnly ? 'relay' : 'all',
    bundlePolicy: 'max-bundle',
  });
}

/** Wait for ICE gathering, but never longer than `timeoutMs`. Partial candidates still often connect. */
export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

export async function createOfferWithCandidates(pc: RTCPeerConnection): Promise<string> {
  await pc.setLocalDescription(await pc.createOffer());
  await waitForIceGathering(pc);
  return pc.localDescription!.sdp;
}

export async function acceptOffer(pc: RTCPeerConnection, sdp: string): Promise<string> {
  await pc.setRemoteDescription({ type: 'offer', sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitForIceGathering(pc);
  return pc.localDescription!.sdp;
}

/** Cap the video bitrate so a phone uplink can feed more than one child. */
export async function capVideoBitrate(pc: RTCPeerConnection, maxBitrate: number, maxFramerate?: number): Promise<void> {
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== 'video') continue;
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = maxBitrate;
    if (maxFramerate) params.encodings[0].maxFramerate = maxFramerate;
    // Keep motion smooth on weak links: drop resolution before frame rate.
    params.degradationPreference = 'maintain-framerate';
    try {
      await sender.setParameters(params);
    } catch {
      // Some browsers reject a field. The stream still works uncapped.
    }
  }
}

/** Resolves when the connection fails or stays disconnected for `graceMs`. */
export function watchFailure(pc: RTCPeerConnection, onFail: () => void, graceMs = 4000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let fired = false;
  const fire = () => {
    if (fired) return;
    fired = true;
    onFail();
  };
  const handler = () => {
    const state = pc.connectionState;
    if (state === 'failed' || state === 'closed') {
      fire();
    } else if (state === 'disconnected') {
      timer ??= setTimeout(fire, graceMs);
    } else if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  pc.addEventListener('connectionstatechange', handler);
  return () => {
    pc.removeEventListener('connectionstatechange', handler);
    if (timer) clearTimeout(timer);
  };
}

/** Bytes of video received so far. A relay uses it to notice a frozen parent. */
export async function inboundVideoBytes(pc: RTCPeerConnection): Promise<number> {
  const stats = await pc.getStats();
  let bytes = 0;
  stats.forEach((report) => {
    if (report.type === 'inbound-rtp' && report.kind === 'video') bytes += report.bytesReceived ?? 0;
  });
  return bytes;
}

/** True if the selected ICE pair uses a TURN relay, so the IP is hidden. */
export async function usesRelay(pc: RTCPeerConnection): Promise<boolean> {
  const stats = await pc.getStats();
  let pairId: string | undefined;
  stats.forEach((r) => {
    if (r.type === 'transport' && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
  });
  if (!pairId) return false;
  const pair = stats.get(pairId);
  const local = pair && stats.get(pair.localCandidateId);
  return local?.candidateType === 'relay';
}
