# 03 — Low-level design (LLD)

**Status:** Proposed domain contracts, not a final Prisma schema. [Architecture index](README.md)

## Entity relationships

```mermaid
erDiagram
    USER ||--o{ WORKFLOW : owns
    WORKFLOW ||--o{ EXECUTION : has
    EXECUTION ||--o{ NODE_EXECUTION : records
    USER {
        string id PK
        string email UK
        string passwordHash
    }
    WORKFLOW {
        string id PK
        string ownerId FK
        string name
        json definition
        string status
        datetime deletedAt
    }
    EXECUTION {
        string id PK
        string workflowId FK
        json workflowSnapshot
        string status
        json output
        json error
    }
    NODE_EXECUTION {
        string executionId FK
        string nodeId
        string status
        json input
        json output
        json error
    }
```

Nodes and edges are logical entities embedded in a JSONB workflow definition, not separate relational tables in the initial proposal. The snapshot preserves historical definitions after editing or soft deletion. Use a unique `(executionId, nodeId)` constraint for logical node results; execution_attempts tracks run and node attempts separately. Add creation/update/run timestamps as appropriate. Never expose password hashes in response DTOs.

## Proposed TypeScript contracts

These are design-level types. Runtime input must be validated; TypeScript does not validate incoming JSON.

```ts
type JsonValue = null | boolean | number | string
  | JsonValue[] | { [key: string]: JsonValue };
type Branch = "true" | "false";
type ComparisonOperator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

interface BaseNode {
  id: string;
  label: string;
  position: { x: number; y: number };
}
interface TriggerNode extends BaseNode {
  type: "trigger";
  config: { mode: "manual" };
}
interface HttpNode extends BaseNode {
  type: "http";
  config: {
    method: "GET" | "POST";
    url: string;
    headers?: Record<string, string>;
    body?: JsonValue;
    timeoutMs: number;
  };
}
interface TransformNode extends BaseNode {
  type: "transform";
  config: { operation: "select"; fields: string[] };
}
interface ConditionNode extends BaseNode {
  type: "condition";
  config: { field: string; operator: ComparisonOperator;
    value: string | number | boolean | null };
}
interface OutputNode extends BaseNode {
  type: "output";
  config: { message: string };
}
type WorkflowNode = TriggerNode | HttpNode | TransformNode
  | ConditionNode | OutputNode;
interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  branch?: Branch;
}
interface WorkflowDefinition {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}
```

Use discriminated unions to narrow configuration by node type. Coordinates affect presentation only. Draft DTOs may be incomplete and need their own runtime schema; the executable type above represents fully configured nodes. Restrict HTTP destinations, methods, headers and bodies at runtime; initial demos should use approved read-only operations. POST is a planned capability subject to explicit safe-use rules.

## Runtime contracts

```ts
type ExecutionStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
type NodeStatus = ExecutionStatus | "SKIPPED";
interface ExecutionError {
  code: string;
  message: string;
  nodeId?: string;
}
interface ExecutorInput {
  executionId: string;
  data: JsonValue;
}
interface ExecutorResult {
  output: JsonValue;
  branch?: Branch;
}
interface NodeExecutor<T extends WorkflowNode> {
  execute(node: T, input: ExecutorInput): Promise<ExecutorResult>;
}
interface ExecutionContext {
  executionId: string;
  workflowId: string;
  currentNodeId: string;
  currentData: JsonValue;
  nodeOutputs: Map<string, JsonValue>;
}
interface NodeExecution {
  executionId: string;
  nodeId: string;
  status: NodeStatus;
  input: JsonValue;
  output: JsonValue;
  error: ExecutionError | null;
  startedAt: Date | null;
  completedAt: Date | null;
  durationMs: number | null;
}
interface ExecutionResult {
  executionId: string;
  status: "COMPLETED" | "FAILED";
  output: JsonValue;
  nodeResults: NodeExecution[];
  error: ExecutionError | null;
}
```

The engine invokes a typed dispatch function rather than using unsafe casts to call an arbitrary executor. A condition returns the original data and a branch decision separately. Missing fields and incompatible operands produce controlled errors. Each run has its own context; in-memory maps are not durable checkpoints.

## Execution lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> RUNNING
    PENDING --> FAILED: startup failure
    RUNNING --> COMPLETED: selected path succeeds
    RUNNING --> FAILED: operation fails
    COMPLETED --> [*]
    FAILED --> [*]
```

Workflow readiness is separate: DRAFT or READY, recomputed when the definition changes. Execution terminal states do not transition back to running in the initial lifecycle. A manual rerun creates a new execution; internal retries and recovery are a later design.

Persist immutable snapshots of the exact validated revision used for each run. Snapshot consistency does not guarantee identical external responses. Structured errors replace earlier string-only sketches to align with API error codes. Actual database null semantics, timestamp serialization and schema migrations will be finalized in Module 5.
