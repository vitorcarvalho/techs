package pt.bin.app

data class Assignment(val child: String, val parent: String, val depth: Int)
data class NodeReport(val parent: String?, val children: List<String>, val capacity: Int)
data class TreeOptions(val maxDepth: Int = 6, val staleAfterMs: Long = 30_000, val pendingTimeoutMs: Long = 15_000)

private data class TreeNode(
    val id: String,
    var parent: String?,
    val children: MutableSet<String> = mutableSetOf(),
    var capacity: Int,
    var depth: Int,
    val joinedAt: Long,
    var lastSeen: Long,
    var pending: Boolean,
)

class TreeCoordinator(
    val rootId: String,
    rootCapacity: Int,
    private val opts: TreeOptions = TreeOptions(),
    now: Long = System.currentTimeMillis(),
) {
    private val nodes = linkedMapOf<String, TreeNode>()

    init {
        nodes[rootId] = TreeNode(rootId, null, mutableSetOf(), maxOf(0, rootCapacity), 0, now, Long.MAX_VALUE, false)
    }

    val viewerCount get() = nodes.size - 1
    fun has(id: String) = nodes.containsKey(id)
    fun parentOf(id: String) = nodes[id]?.parent
    fun childrenOf(id: String) = nodes[id]?.children?.toList().orEmpty()

    fun join(id: String, capacity: Int, now: Long = System.currentTimeMillis()): Assignment? {
        if (id == rootId) return null
        nodes[id]?.let {
            it.capacity = maxOf(0, capacity)
            it.lastSeen = now
            return reattach(id, now)
        }
        val parent = pickParent(setOf(id)) ?: return null
        val node = TreeNode(id, parent.id, mutableSetOf(), maxOf(0, capacity), parent.depth + 1, now, now, true)
        nodes[id] = node
        parent.children += id
        return Assignment(id, parent.id, node.depth)
    }

    fun orphan(id: String, lostParent: String, now: Long = System.currentTimeMillis()): Assignment? {
        val node = nodes[id] ?: return null
        node.lastSeen = now
        if (node.parent == lostParent) {
            nodes[lostParent]?.children?.remove(id)
            node.parent = null
        }
        return reattach(id, now)
    }

    fun report(id: String, report: NodeReport, now: Long = System.currentTimeMillis()) {
        val node = nodes[id] ?: return
        node.lastSeen = now
        node.capacity = maxOf(0, report.capacity)
        if (report.parent != null && report.parent == node.parent) node.pending = false
        val claimed = report.children.filter { nodes.containsKey(it) }.toSet()
        for (child in node.children.toList()) {
            val childNode = nodes[child] ?: continue
            if (child !in claimed && !childNode.pending) {
                node.children.remove(child)
                if (nodes[child]?.parent == id) nodes[child]?.parent = null
            }
        }
    }

    fun leave(id: String): List<String> {
        val node = nodes[id] ?: return emptyList()
        if (id == rootId) return emptyList()
        node.parent?.let { nodes[it]?.children?.remove(id) }
        val orphans = node.children.toList()
        orphans.forEach { nodes[it]?.parent = null }
        nodes.remove(id)
        return orphans
    }

    fun prune(now: Long = System.currentTimeMillis()): List<String> {
        val removed = mutableListOf<String>()
        for (node in nodes.values.toList()) {
            if (node.id == rootId) continue
            val silent = now - node.lastSeen
            if (silent > opts.staleAfterMs || (node.pending && silent > opts.pendingTimeoutMs)) {
                leave(node.id)
                removed += node.id
            }
        }
        return removed
    }

    private fun reattach(id: String, now: Long): Assignment? {
        val node = nodes[id] ?: return null
        node.parent?.let { return Assignment(id, it, node.depth) }
        val exclude = subtree(id)
        val parent = pickParent(exclude, subtreeHeight(id)) ?: return null
        node.parent = parent.id
        node.pending = true
        node.lastSeen = now
        parent.children += id
        setDepth(id, parent.depth + 1)
        return Assignment(id, parent.id, nodes[id]!!.depth)
    }

    private fun pickParent(exclude: Set<String>, extraHeight: Int = 0): TreeNode? {
        var best: TreeNode? = null
        for (node in nodes.values) {
            if (node.id in exclude) continue
            if (node.capacity - node.children.size <= 0) continue
            if (node.depth + 1 + extraHeight > opts.maxDepth) continue
            if (node.pending && node.id != rootId) continue
            if (best == null || better(node, best)) best = node
        }
        return best
    }

    private fun better(a: TreeNode, b: TreeNode): Boolean {
        if (a.depth != b.depth) return a.depth < b.depth
        val fa = a.capacity - a.children.size
        val fb = b.capacity - b.children.size
        if (fa != fb) return fa > fb
        return a.joinedAt < b.joinedAt
    }

    private fun subtree(id: String): Set<String> {
        val out = mutableSetOf<String>()
        val stack = ArrayDeque(listOf(id))
        while (stack.isNotEmpty()) {
            val cur = stack.removeLast()
            if (!out.add(cur)) continue
            nodes[cur]?.children?.let { stack.addAll(it) }
        }
        return out
    }

    private fun subtreeHeight(id: String): Int {
        val node = nodes[id] ?: return 0
        if (node.children.isEmpty()) return 0
        return node.children.maxOf { 1 + subtreeHeight(it) }
    }

    private fun setDepth(id: String, depth: Int) {
        val node = nodes[id] ?: return
        node.depth = depth
        node.children.forEach { setDepth(it, depth + 1) }
    }
}
