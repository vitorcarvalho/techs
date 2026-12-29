import BinCore
import SwiftUI
import WebRTC

struct WatchScreen: View {
    let stream: StreamInfo
    @EnvironmentObject var model: AppModel
    @StateObject private var session = WatchController()
    @State private var chatText = ""

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Color.black
                VideoPane(track: session.track)
                if session.state != .playing {
                    VStack(spacing: 12) {
                        if session.state != .ended { ProgressView() }
                        Text(session.detail)
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal)
                        if session.state != .ended {
                            Button("Refresh") { session.restart(stream: stream, config: model.config) }
                                .buttonStyle(.borderedProminent)
                                .tint(BinTheme.signal)
                        }
                    }
                }
                VStack {
                    HStack {
                        if session.state == .playing {
                            Text("LIVE")
                                .font(.caption.bold())
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(BinTheme.signal, in: Capsule())
                                .foregroundStyle(.white)
                        }
                        Label("\(session.viewers)", systemImage: "eye")
                            .font(.caption)
                            .foregroundStyle(.white)
                        Spacer()
                    }
                    .padding()
                    Spacer()
                }
            }
            .aspectRatio(16 / 9, contentMode: .fit)

            VStack(alignment: .leading, spacing: 8) {
                Text(stream.title).font(.title3.bold())
                Text("Live for \(timeAgo(stream.startedAt))")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                HStack {
                    Button { session.react() } label: {
                        Text("\(session.type.reaction) \(session.reactions)")
                            .font(.headline)
                            .frame(minWidth: 72, minHeight: 44)
                            .background(BinTheme.signal.opacity(0.15), in: Capsule())
                    }
                    .foregroundStyle(.primary)
                    .accessibilityLabel("Send a \(session.type.reactionName). \(session.reactions) so far")
                    ShareLink(item: URL(string: "\(model.config.publicUrl)/watch.html#\(stream.pubkey):\(stream.streamId)")!) {
                        Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44)
                    }
                }
                ScrollView {
                    LazyVStack(alignment: .leading) {
                        ForEach(session.messages, id: \.id) { msg in
                            Text("\(msg.pubkey == stream.pubkey ? "Broadcaster" : shortName(msg.pubkey)): \(msg.text)")
                                .font(.footnote)
                        }
                    }
                }
                HStack {
                    TextField("Chat", text: $chatText)
                        .textFieldStyle(.roundedBorder)
                    Button("Send") {
                        session.send(chatText)
                        chatText = ""
                    }
                    .frame(minWidth: 44, minHeight: 44)
                }
            }
            .padding()
        }
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { session.start(stream: stream, config: model.config) }
        .onDisappear { session.stop() }
    }
}

@MainActor
final class WatchController: ObservableObject {
    enum State { case joining, playing, ended, failed }
    @Published var state: State = .joining
    @Published var detail = "Asking the broadcaster for a place in the stream…"
    @Published var track: RTCVideoTrack?
    @Published var messages: [(id: String, pubkey: String, text: String, at: Int)] = []
    @Published var viewers = 0
    @Published var reactions = 0
    @Published var type: BroadcastType = .general
    private var engine: NativeViewer?
    private var giveUp: Timer?
    private var chat: NostrClient?
    private var ref = ""
    private var stream: StreamInfo?
    private var pendingReactions = 0
    private var reactionFlush: Timer?

    func start(stream: StreamInfo, config: AppConfig) {
        self.stream = stream
        restart(stream: stream, config: config)
    }

    func restart(stream: StreamInfo, config: AppConfig) {
        stop()
        self.stream = stream
        apply(stream)
        state = .joining
        detail = "Asking the broadcaster for a place in the stream…"
        ref = streamRef(pubkey: stream.pubkey, id: stream.streamId)
        let viewer = NativeViewer(config: config, broadcaster: stream.pubkey, streamId: stream.streamId)
        engine = viewer
        viewer.onState = { [weak self] name, text in
            Task { @MainActor in
                self?.detail = text
                if name == "playing" {
                    self?.state = .playing
                    self?.giveUp?.invalidate()
                } else if name == "ended" {
                    self?.state = .ended
                } else if self?.state != .ended {
                    self?.state = .joining
                }
            }
        }
        viewer.onVideo = { [weak self] track in
            Task { @MainActor in self?.track = track }
        }
        viewer.onInfo = { [weak self] info in
            Task { @MainActor in self?.apply(info) }
        }
        viewer.start()
        giveUp = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { [weak self] _ in
            Task { @MainActor in
                self?.engine?.stop()
                self?.state = .failed
                self?.detail = "Could not start the video. Tap Refresh to try again."
            }
        }
        let chatClient = NostrClient(relays: config.relays, signer: EventSigner.ephemeral())
        chat = chatClient
        chatClient.subscribe(filters: [["kinds": [BinProtocol.kindChat, BinProtocol.kindHearts], "#a": [ref], "limit": 200]]) { [weak self] event in
            if event.kind == BinProtocol.kindHearts {
                let n = min(max(Int(event.content) ?? 1, 1), 50)
                Task { @MainActor in self?.reactions += n }
                return
            }
            guard event.kind == BinProtocol.kindChat else { return }
            let text = String(event.content.prefix(280)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return }
            Task { @MainActor in
                self?.messages.append((event.id, event.pubkey, text, event.createdAt))
            }
        }
    }

    func send(_ text: String) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        Task {
            try? await chat?.publish(EventTemplate(kind: BinProtocol.kindChat, createdAt: Int(Date().timeIntervalSince1970), tags: [["a", ref, "", "root"]], content: String(clean.prefix(280))))
        }
    }

    /// Taps are batched like on the website: at most one reaction event every two seconds.
    func react() {
        pendingReactions += 1
        guard reactionFlush == nil else { return }
        reactionFlush = Timer.scheduledTimer(withTimeInterval: 2, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.flushReactions() }
        }
    }

    private func flushReactions() {
        let count = min(pendingReactions, 50)
        pendingReactions = 0
        reactionFlush = nil
        guard count > 0, let chat else { return }
        let ref = self.ref
        Task {
            try? await chat.publish(EventTemplate(kind: BinProtocol.kindHearts, createdAt: Int(Date().timeIntervalSince1970), tags: [["a", ref]], content: String(count)))
        }
    }

    private func apply(_ info: StreamInfo) {
        viewers = info.viewers
        type = info.type
        reactions = max(reactions, info.reactions)
    }

    func stop() {
        flushReactions()
        giveUp?.invalidate()
        giveUp = nil
        engine?.stop()
        engine = nil
        chat?.close()
        chat = nil
        track = nil
    }
}
