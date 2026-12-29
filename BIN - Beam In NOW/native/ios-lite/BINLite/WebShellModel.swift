import Combine
import Foundation

@MainActor
final class WebShellModel: ObservableObject {
    @Published var shareURL = URL(string: "https://bin.pt/")!
    @Published var pathRequest: String?

    func goHome() { pathRequest = "index.html" }
    func goLive() { pathRequest = "broadcast.html" }
}
