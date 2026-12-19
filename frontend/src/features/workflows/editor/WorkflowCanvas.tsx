import { useMemo } from "react";

import {
    ReactFlow,
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    MarkerType
} from "@xyflow/react";

import type { NodeTypes } from "@xyflow/react";

import { Network } from "lucide-react";

import type {
    DraftWorkflowDefinition
} from "../workflow.definition.ts";

import {
    toEditorGraph
} from "./editor.model.ts";

import type {
    EditorNode,
    EditorEdge
} from "./editor.model.ts";

import WorkflowNode from "./WorkflowNode";

import "@xyflow/react/dist/style.css";
import "./editor.css";


const nodeTypes = {
    workflow: WorkflowNode
} satisfies NodeTypes;


const NODE_COLORS = {
    trigger: "#fbbf24",
    http: "#60a5fa",
    transform: "#c084fc",
    condition: "#2dd4bf",
    output: "#4ade80"
};


interface WorkflowCanvasProps {
    definition: DraftWorkflowDefinition;
}


export default function WorkflowCanvas({
    definition
}: WorkflowCanvasProps) {

    const graph = useMemo(
        () => toEditorGraph(definition),
        [definition]
    );

    return (

        <section
            className="ff-canvas"
            aria-label="Workflow graph"
        >

            <ReactFlow<EditorNode, EditorEdge>
                nodes={graph.nodes}
                edges={graph.edges}
                nodeTypes={nodeTypes}
                forceColorMode="dark"

                fitView
                fitViewOptions={{
                    padding: 0.2,
                    maxZoom: 1.25
                }}

                minZoom={0.001}
                maxZoom={2}

                nodesDraggable={false}
                nodesConnectable={false}
                edgesReconnectable={false}
                elementsSelectable={false}

                deleteKeyCode={null}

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

                <Controls
                    showInteractive={false}
                />

                {graph.nodes.length > 0 && (

                    <MiniMap<EditorNode>
                        pannable
                        zoomable
                        nodeColor={node =>
                            NODE_COLORS[
                                node.data.workflowNode.type
                            ]
                        }
                        maskColor="rgba(13, 17, 26, 0.72)"
                    />

                )}

            </ReactFlow>


            {graph.nodes.length === 0 && (

                <div className="ff-empty-graph">

                    <Network
                        size={36}
                        aria-hidden="true"
                    />

                    <strong>
                        No nodes yet
                    </strong>

                    <p>
                        This workflow does not contain any nodes.
                    </p>

                </div>

            )}

        </section>

    );

}