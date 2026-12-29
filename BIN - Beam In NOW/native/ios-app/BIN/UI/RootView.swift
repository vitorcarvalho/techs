import SwiftUI

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack {
            MapScreen()
        }
        .tint(BinTheme.signal)
        .onAppear { model.start() }
        .onDisappear { model.stop() }
    }
}
