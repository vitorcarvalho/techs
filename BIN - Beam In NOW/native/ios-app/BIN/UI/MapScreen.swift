import BinCore
import MapKit
import SwiftUI

struct MapScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var position: MapCameraPosition = .automatic

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("BIN")
                    .font(.system(size: 22, weight: .black, design: .rounded))
                    .foregroundStyle(BinTheme.signal)
                Spacer()
                Text(model.relayUp == 0 ? "Offline" : "\(model.relayUp)/\(model.relayTotal) relays")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(model.relayUp == 0 ? Color.red.opacity(0.15) : Color.green.opacity(0.15), in: Capsule())
                NavigationLink {
                    BroadcastScreen()
                } label: {
                    Label("Go live", systemImage: "record.circle.fill")
                        .labelStyle(.titleAndIcon)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(BinTheme.signal, in: Capsule())
                        .foregroundStyle(.white)
                }
                .frame(minHeight: BinTheme.touch)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            Map(position: $position) {
                ForEach(model.visible.filter { $0.geohash != nil }) { stream in
                    if let hash = stream.geohash, let cell = try? Geo.decodeGeohash(hash) {
                        Annotation(stream.title, coordinate: CLLocationCoordinate2D(latitude: cell.lat, longitude: cell.lon)) {
                            NavigationLink {
                                WatchScreen(stream: stream)
                            } label: {
                                Circle()
                                    .fill(BinTheme.signal)
                                    .frame(width: 16, height: 16)
                                    .overlay(Circle().stroke(.white, lineWidth: 2))
                            }
                        }
                    }
                }
            }
            .mapStyle(.standard)

            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("\(model.visible.count) live now")
                        .font(.headline)
                    Spacer()
                }
                TextField("Search a place, #tag or title", text: $model.filter)
                    .textFieldStyle(.roundedBorder)
                    .frame(minHeight: BinTheme.touch)
                if model.visible.isEmpty {
                    Text("Nobody is live right now.")
                        .foregroundStyle(.secondary)
                        .padding(.vertical, 12)
                } else {
                    List(model.visible) { stream in
                        NavigationLink {
                            WatchScreen(stream: stream)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(stream.title).font(.headline)
                                Text("\(stream.type.reaction) \(stream.type.label) · \(stream.viewers) watching · \(timeAgo(stream.startedAt))")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                    .listStyle(.plain)
                    .frame(minHeight: 180)
                }
            }
            .padding(16)
            .background(.background)
        }
    }
}
