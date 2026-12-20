import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";

import {
    ReactFlow,
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    MarkerType,
    ConnectionMode
} from "@xyflow/react";

import type {
    NodeTypes,
    NodeChangeset,
    ReactFlowInstance,
    XYPosition,
    CoordinateExtent,
    EdgeChangeset,
    SelectionChange,
    OnConnectEnd
} from "@xyflow/react";

import { Network } from "lucide-react";

import type { DraftWorkflowDefinition } from "../workflow.definition.ts";

import { isNodeType, NODE_DRAG_TYPE, toEditorGraph, type WorkflowNodeType } from "./editor.model.ts";

import type { EditorNode, EditorEdge } from "./editor.model.ts";

import { getConnectionError } from "./editor.operations.ts";

import type { GraphConnection } from "./editor.operations.ts";

import WorkflowNode from "./WorkflowNode";

import "@xyflow/react/dist/style.css";
import "./editor.css";


const nodeTypes = {
    workflow: WorkflowNode
} satisfies NodeTypes;

const NODE_EXTENT: CoordinateExtent = [
    [-1000000, -1000000],
    [1000000, 1000000]
];

const FIT_VIEW_OPTIONS = {
    padding: 0.2,
    maxZoom: 1.25
};

const NODE_COLORS = {
    trigger: "#fbbf24",
    http: "#60a5fa",
    transform: "#c084fc",
    condition: "#2dd4bf",
    output: "#4ade80"
};


export interface EditorSelection {
    nodeIds: string[];
    edgeIds: string[];
}

const EMPTY_SELECTION: EditorSelection = {
    nodeIds: [],
    edgeIds: []
};


export interface WorkflowCanvasProps {

    definition: DraftWorkflowDefinition;

    onDropNode?: (type: WorkflowNodeType, position: XYPosition) => void;

    onMoveNodes?: (
        updates: ReadonlyArray<{
            id: string;
            position: XYPosition;
        }>
    ) => void;

    selection?: EditorSelection;

    onSelectionChange?: (
        kind: "nodeIds" | "edgeIds",
        changes: readonly SelectionChange[]
    ) => void;

    onConnect?: (connection: GraphConnection) => void;

    onRemove?: (
        nodeIds: readonly string[],
        edgeIds: readonly string[]
    ) => void;

    onConnectionError?: (message: string | null) => void;

}


type NodeView = Pick<
    EditorNode,
    "measured" | "dragging"
>;


export default function WorkflowCanvas({

    definition,
    onDropNode,
    onMoveNodes,
    selection = EMPTY_SELECTION,
    onSelectionChange,
    onConnect,
    onRemove,
    onConnectionError

}: WorkflowCanvasProps) {

    const graph = useMemo(
        () => toEditorGraph(definition),
        [definition]
    );

    const [nodeView, setNodeView] =
        useState<Map<string, NodeView>>(
            () => new Map()
        );

    const instanceRef = useRef<
        ReactFlowInstance<EditorNode, EditorEdge> | null
    >(null);

    const dropped = useRef(false);
    const previousCount = useRef(graph.nodes.length);


    const nodes = useMemo(

        () => graph.nodes.map(node => ({

            ...node,

            ...nodeView.get(node.id),

            selected: selection.nodeIds.includes(node.id)

        })),

        [graph.nodes, nodeView, selection.nodeIds]

    );


    const edges = useMemo(

        () => graph.edges.map(edge => ({

            ...edge,

            selected: selection.edgeIds.includes(edge.id)

        })),

        [graph.edges, selection.edgeIds]

    );


    useEffect(() => {

        const lastNode = graph.nodes.at(-1);

        if (
            lastNode && !dropped.current &&
            graph.nodes.length > previousCount.current
        ) {

            void instanceRef.current?.setCenter(
                lastNode.position.x + 116,
                lastNode.position.y + 60,
                { zoom: 1 }
            );

        }

        dropped.current = false;
        previousCount.current = graph.nodes.length;

    }, [graph.nodes]);


    const handleNodesChange = useCallback(
        (changes: NodeChangeset<EditorNode>) => {

            const dimensions = changes.getByType("dimensions");

            const positions = changes.getByType("position");

            const selections = changes.getByType("select");


            if (selections.length > 0) {

                onSelectionChange?.("nodeIds", selections);

            }


            if (
                dimensions.length > 0 ||
                positions.length > 0
            ) {

                setNodeView(previous => {

                    const next = new Map(previous);

                    let changed = false;

                    const currentIds = new Set(
                        definition.nodes.map(node => node.id)
                    );


                    for (const id of next.keys()) {

                        if (!currentIds.has(id)) {

                            next.delete(id);

                            changed = true;

                        }

                    }


                    for (const change of dimensions) {

                        if (!currentIds.has(change.id)) continue;

                        const measured =
                            next.get(change.id)?.measured;

                        if (change.dimensions && (

                            change.dimensions.width !== measured?.width ||

                            change.dimensions.height !== measured?.height

                        )) {

                            changed = true;

                            next.set(change.id, {
                                ...next.get(change.id),
                                measured: change.dimensions
                            });

                        }

                    }


                    for (const change of positions) {

                        if (!currentIds.has(change.id)) continue;

                        if (

                            change.dragging !== undefined &&

                            change.dragging !== next.get(change.id)?.dragging

                        ) {

                            changed = true;

                            next.set(change.id, {
                                ...next.get(change.id),
                                dragging: change.dragging
                            });

                        }

                    }

                    return changed ? next : previous;

                });

            }


            const updates = positions.flatMap(change =>

                change.position

                    ? [{
                        id: change.id,
                        position: change.position
                    }]

                    : []

            );


            if (updates.length > 0) {

                onMoveNodes?.(updates);

            }

        },

        [definition.nodes, onMoveNodes, onSelectionChange]

    );


    const handleEdgesChange = useCallback(
        (changes: EdgeChangeset<EditorEdge>) => {

            const selections = changes.getByType("select");

            if (selections.length > 0) {

                onSelectionChange?.("edgeIds", selections);

            }

        },

        [onSelectionChange]

    );


    const validateConnection = useCallback(

        (connection: GraphConnection) =>
            getConnectionError(definition, connection) === null,

        [definition]

    );


    const handleConnectionEnd: OnConnectEnd = (
        _event,
        state
    ) => {

        if (state.isValid !== false) return;

        const from = state.fromHandle;

        const to = state.toHandle;


        if (!from || !to || from.type === to.type) {

            onConnectionError?.(
                "Connect an output handle to an input handle."
            );

            return;

        }

        const source = from.type === "source" ? from : to;

        const target = from.type === "target" ? from : to;


        const message = getConnectionError(definition, {

            source: source.nodeId,

            target: target.nodeId,

            sourceHandle: source.id ?? null,

            targetHandle: target.id ?? null

        });


        onConnectionError?.(
            message ?? "This connection is not allowed."
        );

    };


    return (

        <section
            className="ff-canvas"
            aria-label="Workflow graph"
            onDragOver={event => {
                if (onDropNode && event.dataTransfer.types.includes(NODE_DRAG_TYPE)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }
            }}
            onDrop={event => {
                event.preventDefault();
                const type = event.dataTransfer.getData(NODE_DRAG_TYPE);
                const instance = instanceRef.current;
                if (!instance || !onDropNode || !isNodeType(type)) return;
                const position = instance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
                dropped.current = true;
                onDropNode(type, position);
            }}
        >

            <ReactFlow<EditorNode, EditorEdge>

                nodes={nodes}

                onInit={instance => {
                    instanceRef.current = instance;
                }}

                onNodesChange={handleNodesChange}

                nodeExtent={NODE_EXTENT}

                edges={edges}

                onEdgesChange={handleEdgesChange}

                nodeTypes={nodeTypes}

                forceColorMode="dark"

                fitView

                fitViewOptions={FIT_VIEW_OPTIONS}

                minZoom={0.001}

                maxZoom={2}

                nodesDraggable={Boolean(onMoveNodes)}

                nodesConnectable={Boolean(onConnect)}

                connectionMode={ConnectionMode.Strict}

                isValidConnection={validateConnection}

                onConnect={onConnect}

                onConnectStart={() => onConnectionError?.(null)}

                onClickConnectStart={() => onConnectionError?.(null)}

                onConnectEnd={handleConnectionEnd}

                onClickConnectEnd={handleConnectionEnd}

                edgesReconnectable={false}

                elementsSelectable={Boolean(onSelectionChange)}

                deleteKeyCode={onRemove ? "Delete" : null}

                onDelete={({ nodes: deletedNodes, edges: deletedEdges }) => {

                    onRemove?.(
                        deletedNodes.map(node => node.id),
                        deletedEdges.map(edge => edge.id)
                    );

                }}

                defaultEdgeOptions={{

                    markerEnd: {
                        type: MarkerType.ArrowClosed
                    },

                    style: {
                        strokeWidth: 2
                    }

                }}

            >

                <Background
                    variant={BackgroundVariant.Dots}
                    gap={22}
                    size={1.2}
                    color="#303a4b"
                />

                <Controls showInteractive={false} />


                {graph.nodes.length > 0 && (

                    <MiniMap<EditorNode>
                        pannable
                        zoomable
                        nodeColor={node =>
                            NODE_COLORS[node.data.workflowNode.type]
                        }
                        maskColor="rgba(13, 17, 26, 0.72)"
                    />

                )}

            </ReactFlow>


            {graph.nodes.length === 0 && (

                <div className="ff-empty-graph">

                    <Network size={36} aria-hidden="true" />

                    <strong>No nodes yet</strong>

                    <p>
                        Add a node from the palette to get started.
                    </p>

                </div>

            )}

        </section>

    );

}