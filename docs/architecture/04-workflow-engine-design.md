# 04 — Workflow graph and execution engine

**Status:** Module 10 implements direct linear traversal, trigger, HTTP and output. The full branching design below targets Module 11. [Architecture index](README.md)

## Graph representation

The initial executable workflow is a rooted directed acyclic graph (DAG) with no joins or parallel fan-out. The frontend sends node and edge arrays. The backend converts them into an efficient representation.

```mermaid
flowchart TD
    n1["n1: Trigger"] --> n2["n2: HTTP"]
    n2 --> n3["n3: Transform"]
    n3 --> n4{"n4: stock below 10?"}
    n4 -->|true| n5["n5: Low stock"]
    n4 -->|false| n6["n6: Stock OK"]
```

| Node | Outgoing edges | In-degree |
|---|---|---:|
| n1 | n2 | 0 |
| n2 | n3 | 1 |
| n3 | n4 | 1 |
| n4 | n5 (true), n6 (false) | 1 |
| n5 | None | 1 |
| n6 | None | 1 |

Use `Map<string, WorkflowNode>` for ID lookup, `Map<string, WorkflowEdge[]>` for adjacency lists, `Map<string, number>` for in-degree and `Set<string>` for reachability. An adjacency list uses O(V+E) space instead of an adjacency matrix's O(V²).

## Validation invariants

1. Enforce runtime schemas, size limits and valid configurations; reject unsupported node types.
2. Node and edge IDs must be unique; each edge endpoint must exist.
3. Exactly one manual trigger; its in-degree is zero. Every other node has in-degree one.
4. Every ordinary nonterminal node has exactly one outgoing edge without a branch label. Output nodes have none.
5. Every condition has exactly two outgoing edges, one labeled `true` and one `false`.
6. No cycles or unreachable nodes; every possible path ends at an output.
7. All HTTP configurations must satisfy the destination and operation security policy; recheck at execution time.

Drafts need basic safe schemas and bounds, but need not satisfy executable completeness. Full validation is required before creating a run. With the chosen degree and reachability rules some cycle checks are logically redundant, but explicit DFS cycle detection gives useful diagnostics and supports future extensions.

## DFS and cycle detection

After validating IDs and references, construct adjacency lists and in-degree in O(V+E). Three-color DFS visits each component to detect cycles:

```text
visit(id):
  if color[id] == GRAY: report cycle
  if color[id] == BLACK: return
  color[id] = GRAY
  for edge in adjacency[id]:
      visit(edge.target)
  color[id] = BLACK

for each node:
  if WHITE: visit(node.id)
```

Separately traverse from the trigger using a visited set. If its size is smaller than the node count, report unreachable IDs. Bound recursion with the workflow-size cap or use an explicit stack. Validation inspects every branch without invoking external services.

## Execution pseudocode

```text
validate snapshot and build graph maps
initialize context and node records
current = trigger; data = null
while current exists:
    check run deadline and cancellation signal
    mark current RUNNING
    execute current via typed registry using config and data
    if execution fails:
        record sanitized error and FAILED status
        mark unexecuted nodes SKIPPED with reason
        finalize FAILED; stop
    record output and COMPLETED status
    data = result.output
    if current is output:
        mark unselected nodes SKIPPED
        finalize COMPLETED; stop
    if condition:
        choose edge matching result.branch
    else:
        choose sole outgoing edge
    current = nodeMap[selected edge.target]
```

Treat missing edges, invalid executor output and exceeded limits as controlled errors. Never treat an unexpected missing edge as successful completion. Use a step cap as defense in depth. Finalize node records and execution state consistently; later checkpointing commits the result and next-step state together.

A condition preserves incoming data and returns its branch independently. With sample stock = 5, the path is n1 → n2 → n3 → n4 → n5; n6 is skipped. With stock = 20, n6 runs instead. Failure at n2 stops execution and leaves subsequent nodes skipped. Topological sorting is valid for dependency ordering but executing every node in that order would ignore conditional branch semantics.

## Complexity and limits

| Operation | Time | Auxiliary space |
|---|---|---|
| Build node lookup | O(V) | O(V) |
| Build adjacency and in-degree | O(V+E) | O(V+E) |
| DFS cycle/reachability checks | O(V+E) | O(V) beyond graph |
| Follow selected path of K nodes | O(K) | O(K) result references |
| Mark skipped nodes | O(V) | O(V) records |

These bounds assume efficient average-case map access and exclude payload sizes, database I/O and operation cost. Total overhead is O(V+E) plus the cost of the K selected operations. External network latency may dominate. Bound retained JSON sizes and total runtime.

## Test scenarios

| Case | Expected result |
|---|---|
| Valid linear graph | Complete at output |
| Stock 5 / stock 20 / stock 10 | True / false / false branch |
| Directed cycle or self-loop | Reject before execution |
| Missing edge target or duplicate ID | Reject |
| Disconnected node or join | Reject |
| Missing/duplicate condition branch | Reject |
| Missing transform field or invalid operands | Controlled node failure |
| HTTP timeout or unsafe destination | Reject or fail safely; no downstream operations |
| Edit workflow during execution | Run uses captured snapshot |

Module 10 verifies linear traversal, invalid graphs, HTTP policy and failure persistence using deterministic fixtures. Branch selection and field selection tests belong to Module 11. See [implementation and limits](../backend/02-direct-execution.md).
