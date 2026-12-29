import Foundation

public struct TreeOptions: Sendable {
    public var maxDepth: Int
    public var staleAfterMs: Int
    public var pendingTimeoutMs: Int
    public static let `default` = TreeOptions(maxDepth: 6, staleAfterMs: 30_000, pendingTimeoutMs: 15_000)
    public init(maxDepth: Int = 6, staleAfterMs: Int = 30_000, pendingTimeoutMs: Int = 15_000) {
        self.maxDepth = maxDepth
        self.staleAfterMs = staleAfterMs
        self.pendingTimeoutMs = pendingTimeoutMs
    }
}

public struct Assignment: Equatable, Sendable {
    public var child: String
    public var parent: String
    public var depth: Int
}

public struct NodeReport: Equatable, Sendable {
    public var parent: String?
    public var children: [String]
    public var capacity: Int

    public init(parent: String?, children: [String], capacity: Int) {
        self.parent = parent
        self.children = children
        self.capacity = capacity
    }
}

private struct TreeNode {
    var id: String
    var parent: String?
    var children: Set<String>
    var capacity: Int
    var depth: Int
    var joinedAt: Int64
    var lastSeen: Int64
    var pending: Bool
}

public final class TreeCoordinator: @unchecked Sendable {
    private var nodes: [String: TreeNode] = [:]
    public let rootId: String
    private let opts: TreeOptions

    public init(rootId: String, rootCapacity: Int, opts: TreeOptions = .default, now: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) {
        self.rootId = rootId
        self.opts = opts
        nodes[rootId] = TreeNode(
            id: rootId,
            parent: nil,
            children: [],
            capacity: max(0, rootCapacity),
            depth: 0,
            joinedAt: now,
            lastSeen: Int64.max,
            pending: false
        )
    }

    public var viewerCount: Int { nodes.count - 1 }

    public func has(_ id: String) -> Bool { nodes[id] != nil }
    public func parentOf(_ id: String) -> String? { nodes[id]?.parent }
    public func childrenOf(_ id: String) -> [String] { Array(nodes[id]?.children ?? []) }
    public func depthOf(_ id: String) -> Int? { nodes[id]?.depth }

    public func setRootCapacity(_ capacity: Int) {
        mutate(rootId) { $0.capacity = max(0, capacity) }
    }

    public func join(_ id: String, capacity: Int, now: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Assignment? {
        if id == rootId { return nil }
        if nodes[id] != nil {
            mutate(id) {
                $0.capacity = max(0, capacity)
                $0.lastSeen = now
            }
            return reattach(id, now: now)
        }
        guard let parent = pickParent(exclude: [id]) else { return nil }
        let node = TreeNode(
            id: id,
            parent: parent.id,
            children: [],
            capacity: max(0, capacity),
            depth: parent.depth + 1,
            joinedAt: now,
            lastSeen: now,
            pending: true
        )
        nodes[id] = node
        mutate(parent.id) { $0.children.insert(id) }
        return Assignment(child: id, parent: parent.id, depth: node.depth)
    }

    public func orphan(_ id: String, lostParent: String, now: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Assignment? {
        guard nodes[id] != nil else { return nil }
        mutate(id) { $0.lastSeen = now }
        if nodes[id]?.parent == lostParent {
            mutate(lostParent) { $0.children.remove(id) }
            mutate(id) { $0.parent = nil }
        }
        return reattach(id, now: now)
    }

    public func report(_ id: String, _ report: NodeReport, now: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) {
        guard nodes[id] != nil else { return }
        mutate(id) {
            $0.lastSeen = now
            $0.capacity = max(0, report.capacity)
            if let parent = report.parent, parent == $0.parent { $0.pending = false }
        }
        let claimed = Set(report.children.filter { nodes[$0] != nil })
        let current = nodes[id]!.children
        for child in current {
            guard let childNode = nodes[child] else { continue }
            if !claimed.contains(child), !childNode.pending {
                mutate(id) { $0.children.remove(child) }
                if nodes[child]?.parent == id { mutate(child) { $0.parent = nil } }
            }
        }
    }

    @discardableResult
    public func leave(_ id: String) -> [String] {
        guard let node = nodes[id], id != rootId else { return [] }
        if let parent = node.parent { mutate(parent) { $0.children.remove(id) } }
        let orphans = Array(node.children)
        for child in orphans { mutate(child) { $0.parent = nil } }
        nodes.removeValue(forKey: id)
        return orphans
    }

    public func prune(now: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> [String] {
        var removed: [String] = []
        for node in Array(nodes.values) {
            if node.id == rootId { continue }
            let silentFor = now - node.lastSeen
            let stalePending = node.pending && silentFor > Int64(opts.pendingTimeoutMs)
            if silentFor > Int64(opts.staleAfterMs) || stalePending {
                leave(node.id)
                removed.append(node.id)
            }
        }
        return removed
    }

    public func detached() -> [String] {
        nodes.values.filter { $0.id != rootId && $0.parent == nil }.map(\.id)
    }

    private func mutate(_ id: String, _ body: (inout TreeNode) -> Void) {
        guard var node = nodes[id] else { return }
        body(&node)
        nodes[id] = node
    }

    private func reattach(_ id: String, now: Int64) -> Assignment? {
        guard let node = nodes[id] else { return nil }
        if let parent = node.parent {
            return Assignment(child: id, parent: parent, depth: node.depth)
        }
        let exclude = subtree(id)
        guard let parent = pickParent(exclude: exclude, extraHeight: subtreeHeight(id)) else { return nil }
        mutate(id) {
            $0.parent = parent.id
            $0.pending = true
            $0.lastSeen = now
        }
        mutate(parent.id) { $0.children.insert(id) }
        setDepth(id, parent.depth + 1)
        return Assignment(child: id, parent: parent.id, depth: nodes[id]!.depth)
    }

    private func pickParent(exclude: Set<String>, extraHeight: Int = 0) -> TreeNode? {
        var best: TreeNode?
        for node in nodes.values {
            if exclude.contains(node.id) { continue }
            let free = node.capacity - node.children.count
            if free <= 0 { continue }
            if node.depth + 1 + extraHeight > opts.maxDepth { continue }
            if node.pending && node.id != rootId { continue }
            if best == nil || better(node, best!) { best = node }
        }
        return best
    }

    private func better(_ a: TreeNode, _ b: TreeNode) -> Bool {
        if a.depth != b.depth { return a.depth < b.depth }
        let fa = a.capacity - a.children.count
        let fb = b.capacity - b.children.count
        if fa != fb { return fa > fb }
        return a.joinedAt < b.joinedAt
    }

    private func subtree(_ id: String) -> Set<String> {
        var out: Set<String> = []
        var stack = [id]
        while let cur = stack.popLast() {
            if out.contains(cur) { continue }
            out.insert(cur)
            stack.append(contentsOf: nodes[cur]?.children ?? [])
        }
        return out
    }

    private func subtreeHeight(_ id: String) -> Int {
        guard let node = nodes[id], !node.children.isEmpty else { return 0 }
        var h = 0
        for c in node.children { h = max(h, 1 + subtreeHeight(c)) }
        return h
    }

    private func setDepth(_ id: String, _ depth: Int) {
        guard nodes[id] != nil else { return }
        mutate(id) { $0.depth = depth }
        for c in nodes[id]?.children ?? [] { setDepth(c, depth + 1) }
    }
}
