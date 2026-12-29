// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BinCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "BinCore", targets: ["BinCore"])],
    targets: [
        .target(name: "BinCore"),
        .testTarget(name: "BinCoreTests", dependencies: ["BinCore"]),
    ]
)
