import SwiftUI
import UIKit

/// Native chrome around the bundled site: map, watch and go-live stay in the
/// WebView, while share, keep-awake and permission prompts are native. That
/// extra shell is what Apple guideline 4.2 asks for, beyond a plain website.
struct RootView: View {
    @StateObject private var shell = WebShellModel()

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text("BIN")
                    .font(.system(size: 20, weight: .heavy, design: .rounded))
                    .foregroundStyle(Color(red: 0.96, green: 0.25, blue: 0.37))
                Text("Lite")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    shell.goHome()
                } label: {
                    Image(systemName: "map")
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Map")
                Button {
                    shell.goLive()
                } label: {
                    Label("Go live", systemImage: "record.circle")
                        .labelStyle(.iconOnly)
                        .frame(width: 44, height: 44)
                        .foregroundStyle(Color(red: 0.96, green: 0.25, blue: 0.37))
                }
                .accessibilityLabel("Go live")
                ShareLink(item: shell.shareURL) {
                    Image(systemName: "square.and.arrow.up")
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Share")
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 4)
            .background(.bar)

            WebShellView(model: shell)
                .ignoresSafeArea(edges: .bottom)
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
    }
}
