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
    MiniMap,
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

import FlowEdge from "./FlowEdge";
import { layoutMoves } from "./layout";
import { WORKFLOW_LIMITS } from "../workflow.definition";
import { Minus, Plus, Maximize, Waypoints, Network } from "lucide-react";

import type { DraftWorkflowDefinition } from "../workflow.definition.ts";

import { isNodeType, NODE_DRAG_TYPE, toEditorGraph, type WorkflowNodeType } from "./editor.model.ts";

import type { EditorNode, EditorEdge } from "./editor.model.ts";

import { getConnectionError } from "./editor.operations.ts";

import type { GraphConnection } from "./editor.operations.ts";

import WorkflowNode from "./WorkflowNode";

import "@xyflow/react/dist/style.css";
import "./editor.css";


const duration = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 280;
const edgeTypes = { flow: FlowEdge };
const nodeTypes = {
    workflow: WorkflowNode
} satisfies NodeTypes;

const NODE_EXTENT: CoordinateExtent = [
    [-1000000, -1000000],
    [1000000, 1000000]
];

const FIT_VIEW_OPTIONS = {
    padding: 0.16,
    maxZoom: 1.25
};

const NODE_COLORS = {
    trigger: "#bf68ff",
    http: "#35e6ff",
    transform: "#798aff",
    condition: "#ffcb59",
    output: "#31edc1"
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
    invalid?: readonly string[];
    locate?: { id:string };

    definition: DraftWorkflowDefinition;

    onDropNode?: (type: WorkflowNodeType, position?: XYPosition) => void;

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

    definition, invalid, locate,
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

    const [zoom,setZoom] = useState(100);

    useEffect(() => {
        if (locate) void instanceRef.current?.fitView({ nodes:[{ id:locate.id }], maxZoom:1, duration:duration() });
    }, [locate]);
    function arrange() {
        const sizes = new Map([...nodeView].map(([id,view]) => [id, view.measured ?? {}]));
        onMoveNodes?.(layoutMoves(definition, sizes));
        requestAnimationFrame(() => void instanceRef.current?.fitView({...FIT_VIEW_OPTIONS, duration:duration()}));
    }
    const dropped = useRef(false);
    const previousCount = useRef(graph.nodes.length);


    const nodes = useMemo(

        () => graph.nodes.map(node => ({

            ...node,

            ...nodeView.get(node.id),
            data: invalid?.includes(node.id) ? {...node.data, invalid:true} : node.data,

            selected: selection.nodeIds.includes(node.id)

        })),

        [graph.nodes, nodeView, selection.nodeIds, invalid]

    );


    const edges = useMemo(

        () => graph.edges.map(edge => ({

            ...edge, type:"flow",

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
                lastNode.position.x + 128,
                lastNode.position.y + 80,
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
            className={"ff-canvas" + (edges.length > 40 ? " ff-large" : "")}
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
                const occupied = definition.nodes.some(n =>
                    Math.abs(n.position.x-position.x) < 270 && Math.abs(n.position.y-position.y) < 180);
                dropped.current = !occupied;
                onDropNode(type, occupied ? undefined : position);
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
                edgeTypes={edgeTypes}
                onMove={(_, viewport) => setZoom(Math.round(viewport.zoom * 100))}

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

            >

                <Background
                    variant={BackgroundVariant.Dots}
                    gap={18}
                    size={0.95}
                    color="#28568b"
                />

                {graph.nodes.length > 0 && (

                    <MiniMap<EditorNode>
                        width={215} height={104}
                        nodeBorderRadius={10}
                        maskStrokeColor="#bcaaff"
                        pannable
                        zoomable
                        nodeStrokeColor={node => NODE_COLORS[node.data.workflowNode.type]}
                        nodeColor={node =>
                            NODE_COLORS[node.data.workflowNode.type]
                        }
                        maskColor="rgba(2, 5, 24, 0.68)"
                    />

                )}

            </ReactFlow>
            <div className="ff-zoom ff-dock">
                <button aria-label="Zoom out" onClick={() => void instanceRef.current?.zoomOut({duration:duration()})}><Minus /></button>
                <span>{zoom}%</span>
                <button aria-label="Zoom in" onClick={() => void instanceRef.current?.zoomIn({duration:duration()})}><Plus /></button>
                <button aria-label="Fit view" onClick={() => void instanceRef.current?.fitView({...FIT_VIEW_OPTIONS,duration:duration()})}><Maximize /></button>
                <button aria-label="Auto layout" title="Auto layout" disabled={!onMoveNodes || !nodes.length} onClick={arrange}><Waypoints /><span>Auto layout</span></button>
            </div>
            <div className="ff-count">{nodes.length}/{WORKFLOW_LIMITS.MAX_NODES} nodes · {edges.length} connections</div>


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