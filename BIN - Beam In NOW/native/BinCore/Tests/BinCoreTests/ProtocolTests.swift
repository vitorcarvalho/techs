import XCTest
@testable import BinCore

final class ProtocolTests: XCTestCase {
    let pk = String(repeating: "a", count: 64)

    func sign(_ t: EventTemplate) -> SignedEvent {
        SignedEvent(kind: t.kind, createdAt: t.createdAt, tags: t.tags, content: t.content, id: String(repeating: "0", count: 64), pubkey: pk, sig: String(repeating: "0", count: 128))
    }

    var base: AnnounceInput {
        AnnounceInput(
            id: "0123456789abcdef",
            title: "Avenida da Liberdade",
            status: .live,
            startedAt: 1000,
            geohash: "eycs0",
            tags: ["#Protest", "lisboa", "beaminnow"],
            viewers: 7,
            protectedMode: true,
            watchUrl: "https://bin.pt/watch.html#x",
            now: 2000
        )
    }

    func testRoundTrip() {
        let info = parseAnnouncement(sign(buildAnnouncement(base)))!
        XCTAssertEqual(info.pubkey, pk)
        XCTAssertEqual(info.streamId, base.id)
        XCTAssertEqual(info.title, base.title)
        XCTAssertEqual(info.status, .live)
        XCTAssertEqual(info.geohash, "eycs0")
        XCTAssertEqual(info.tags, ["protest", "lisboa"])
        XCTAssertEqual(info.viewers, 7)
        XCTAssertTrue(info.protectedMode)
        XCTAssertEqual(info.updatedAt, 2000)
    }

    func testTypeAndReactions() {
        var input = base
        input.type = .protest
        input.reactions = 42
        let info = parseAnnouncement(sign(buildAnnouncement(input)))!
        XCTAssertEqual(info.type, .protest)
        XCTAssertEqual(info.reactions, 42)
        var old = buildAnnouncement(base)
        old.tags = old.tags.map { $0.first == "bin" ? ["bin", "1", "open"] : $0 }
        XCTAssertEqual(parseAnnouncement(sign(old))!.type, .general)
    }

    func testOmitsStreamingTag() {
        let tpl = buildAnnouncement(base)
        XCTAssertFalse(tpl.tags.contains { $0.first == "streaming" })
    }

    func testRejectsOtherApps() {
        var tpl = buildAnnouncement(base)
        tpl.tags.removeAll { $0.first == "bin" }
        XCTAssertNil(parseAnnouncement(sign(tpl)))
    }

    func testSilentBroadcasterEnded() {
        let info = parseAnnouncement(sign(buildAnnouncement(base)))!
        XCTAssertTrue(isLive(info, nowMs: 2000 * 1000 + 60_000))
        XCTAssertFalse(isLive(info, nowMs: 2000 * 1000 + 10 * 60_000))
    }

    func testNewestWins() {
        var map: [String: StreamInfo] = [:]
        let older = parseAnnouncement(sign(buildAnnouncement(AnnounceInput(id: base.id, title: base.title, status: .live, startedAt: 1000, geohash: "eycs0", tags: base.tags, viewers: 7, protectedMode: true, watchUrl: base.watchUrl, now: 10))))!
        let newer = parseAnnouncement(sign(buildAnnouncement(AnnounceInput(id: base.id, title: base.title, status: .live, startedAt: 1000, geohash: "eycs0", tags: base.tags, viewers: 9, protectedMode: true, watchUrl: base.watchUrl, now: 20))))!
        XCTAssertTrue(mergeAnnouncement(&map, newer))
        XCTAssertFalse(mergeAnnouncement(&map, older))
        XCTAssertEqual(map.values.first?.viewers, 9)
    }

    func testParseSignal() {
        let join = parseSignal("{\"t\":\"join\",\"s\":\"x\",\"cap\":2,\"mobile\":true}")
        XCTAssertEqual(join, .join(s: "x", cap: 2, mobile: true))
        XCTAssertEqual(parseSignal("{\"t\":\"assign\",\"s\":\"x\",\"parent\":\"\(pk)\",\"depth\":1}")?.typeName, "assign")
        XCTAssertNil(parseSignal("not json"))
        XCTAssertNil(parseSignal("{\"t\":\"join\",\"s\":\"x\",\"cap\":999}"))
        XCTAssertNil(parseSignal("{\"t\":\"assign\",\"s\":\"x\",\"parent\":\"nothex\",\"depth\":1}"))
        XCTAssertNil(parseSignal("{\"t\":\"offer\",\"s\":\"x\",\"sdp\":\"\(String(repeating: "a", count: 30_000))\"}"))
        XCTAssertNil(parseSignal("{\"t\":\"unknown\",\"s\":\"x\"}"))
    }

    func testSplitTitle() {
        let r = splitTitle("March on #Lisboa  #climate now")
        XCTAssertEqual(r.title, "March on #Lisboa #climate now")
        XCTAssertEqual(r.tags, ["lisboa", "climate"])
        XCTAssertEqual(splitTitle("   ").title, "Live now")
    }

    func testNormaliseTags() {
        XCTAssertEqual(normaliseTags(["#A", "a", " b ", "c!", "d", "e", "f", "g"]), ["a", "b", "c", "d", "e"])
    }

    func testTreeJoin() {
        let tree = TreeCoordinator(rootId: pk, rootCapacity: 2)
        let child = String(repeating: "b", count: 64)
        let a = tree.join(child, capacity: 1)!
        XCTAssertEqual(a.parent, pk)
        XCTAssertEqual(tree.viewerCount, 1)
    }
}
