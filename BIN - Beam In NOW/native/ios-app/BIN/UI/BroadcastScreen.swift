import BinCore
import SwiftUI
import WebRTC

struct BroadcastScreen: View {
    @EnvironmentObject var model: AppModel
    @StateObject private var live = BroadcastController()
    @State private var title = ""
    @State private var choosingType = false

    var body: some View {
        ZStack {
            VideoPane(track: live.previewTrack, mirrored: live.front)
                .ignoresSafeArea()
            VStack {
                HStack {
                    if live.isLive {
                        Text("LIVE").font(.caption.bold()).padding(6).background(BinTheme.signal, in: Capsule()).foregroundStyle(.white)
                        Text(live.timerText).foregroundStyle(.white)
                        Label("\(live.viewers)", systemImage: "eye").foregroundStyle(.white)
                        Text("\(live.type.reaction) \(live.reactions)")
                            .foregroundStyle(.white)
                            .accessibilityLabel("\(live.reactions) \(live.type.reactionName) reactions")
                    }
                    Spacer()
                    Text(live.locationLabel)
                        .font(.caption)
                        .padding(8)
                        .background(.black.opacity(0.45), in: Capsule())
                        .foregroundStyle(.white)
                }
                .padding()
                Spacer()
                if !live.isLive {
                    VStack(spacing: 12) {
                        TextField("What's happening? Add #tags", text: $title)
                            .padding()
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12))
                        HStack {
                            flipButton
                            Spacer()
                            Button {
                                choosingType = true
                            } label: {
                                Text("Go live")
                                    .font(.headline)
                                    .frame(width: 96, height: 96)
                                    .background(BinTheme.signal, in: Circle())
                                    .foregroundStyle(.white)
                            }
                            .disabled(live.starting)
                            Spacer()
                            Color.clear.frame(width: 44, height: 44)
                        }
                    }
                    .padding()
                } else {
                    HStack(spacing: 16) {
                        flipButton
                        Button("End") { live.end() }
                            .frame(minWidth: 44, minHeight: 44)
                            .padding(.horizontal, 24)
                            .background(.black.opacity(0.6), in: Capsule())
                            .foregroundStyle(.white)
                    }
                    .padding(.bottom, 32)
                }
            }
        }
        .onAppear { live.prepare() }
        .onDisappear { if !live.isLive { live.teardown() } }
        .navigationTitle("Go live")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $choosingType) {
            BroadcastTypePicker { type in
                choosingType = false
                live.goLive(title: title, type: type, config: model.config)
            }
            .presentationDetents([.medium])
        }
        .alert("Broadcast", isPresented: Binding(get: { live.error != nil }, set: { if !$0 { live.error = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(live.error ?? "")
        }
    }

    private var flipButton: some View {
        Button { live.flip() } label: {
            Image(systemName: "arrow.triangle.2.circlepath.camera")
                .frame(width: 44, height: 44)
                .background(.black.opacity(0.45), in: Circle())
                .foregroundStyle(.white)
        }
        .accessibilityLabel("Switch camera")
    }
}

struct BroadcastTypePicker: View {
    let onPick: (BroadcastType) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("What are you broadcasting?").font(.title3.bold())
            Text("Viewers react with the matching icon.").font(.subheadline).foregroundStyle(.secondary)
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                ForEach(BroadcastType.allCases) { type in
                    Button { onPick(type) } label: {
                        VStack(spacing: 4) {
                            Text(type.reaction).font(.largeTitle)
                            Text(type.label).font(.headline)
                            Text(type.hint).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity, minHeight: 110)
                        .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding()
    }
}

@MainActor
final class BroadcastController: ObservableObject {
    let camera = CameraEngine()
    @Published var previewTrack: RTCVideoTrack?
    @Published var isLive = false
    @Published var starting = false
    @Published var viewers = 0
    @Published var reactions = 0
    @Published var type: BroadcastType = .general
    @Published var front = false
    @Published var timerText = "00:00"
    @Published var locationLabel = "Locating…"
    @Published var error: String?
    private var engine: NativeBroadcaster?
    private var timer: Timer?
    private var startedAt = Date()
    private let locator = Locator()

    func prepare() {
        camera.start()
        front = camera.front
        previewTrack = camera.videoTrack
        locator.start { [weak self] text in
            Task { @MainActor in
                self?.locationLabel = text
                self?.engine?.updateLocation(self?.locator.geohash)
            }
        }
    }

    func flip() {
        camera.flip()
        front = camera.front
    }

    func goLive(title: String, type: BroadcastType, config: AppConfig) {
        starting = true
        self.type = type
        reactions = 0
        let split = splitTitle(title)
        let engine = NativeBroadcaster(config: config, title: split.title, tags: split.tags, type: type, geohash: locator.geohash, camera: camera)
        self.engine = engine
        engine.onViewers = { [weak self] n in Task { @MainActor in self?.viewers = n } }
        engine.onReactions = { [weak self] n in Task { @MainActor in self?.reactions = n } }
        engine.onError = { [weak self] m in Task { @MainActor in self?.error = m; self?.starting = false } }
        startedAt = Date()
        engine.start()
        isLive = true
        starting = false
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                self.timerText = formatDuration(Date().timeIntervalSince(self.startedAt))
            }
        }
    }

    func end() {
        timer?.invalidate()
        engine?.stop()
        engine = nil
        isLive = false
        teardown()
    }

    func teardown() {
        camera.stop()
        locator.stop()
        previewTrack = nil
    }
}
