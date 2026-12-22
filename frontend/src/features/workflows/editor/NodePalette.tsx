import {
    Zap,
    Globe,
    Braces,
    GitBranch,
    ArrowRight
} from "lucide-react";

import { WORKFLOW_LIMITS } from "../workflow.definition.ts";

import type {
    DraftWorkflowDefinition
} from "../workflow.definition.ts";

import { NODE_DRAG_TYPE, NODE_LABELS } from "./editor.model.ts";

import type { WorkflowNodeType } from "./editor.model.ts";


const items = [
    { type: "trigger", icon: Zap },
    { type: "http", icon: Globe },
    { type: "transform", icon: Braces },
    { type: "condition", icon: GitBranch },
    { type: "output", icon: ArrowRight }
] as const;


interface NodePaletteProps {
    definition: DraftWorkflowDefinition;
    onAdd: (type: WorkflowNodeType) => void;
}


export default function NodePalette({
    definition,
    onAdd
}: NodePaletteProps) {

    const full =
        definition.nodes.length >= WORKFLOW_LIMITS.MAX_NODES;

    const hasTrigger = definition.nodes.some(
        node => node.type === "trigger"
    );

    return (

        <section
            className="ff-palette"
            aria-label="Node palette"
        >

            {full && <span role="status">Node limit reached</span>}
            <div className="ff-palette-heading sr">

                <h2>Add node</h2>

                <span>
                    {definition.nodes.length}/{WORKFLOW_LIMITS.MAX_NODES} nodes
                </span>

            </div>


            <div className="ff-palette-items">

                {items.map(({ type, icon: Icon }) => (

                    <button
                        key={type}
                        type="button"
                        className={`ff-palette-button ff-node--${type}`}
                        title={full ? "Node limit reached" : type === "trigger" && hasTrigger ? "Only one manual trigger is allowed" : NODE_LABELS[type]}
                        aria-label={`Add ${NODE_LABELS[type]}`}
                        disabled={
                            full ||
                            (type === "trigger" && hasTrigger)
                        }
                        draggable={!full && !(type === "trigger" && hasTrigger)}
                        onDragStart={event => {
                            event.dataTransfer.effectAllowed = "copy";
                            event.dataTransfer.setData(NODE_DRAG_TYPE, type);
                        }}
                        onClick={() => onAdd(type)}
                    >

                        <Icon size={24} aria-hidden="true" />

                        <span>{NODE_LABELS[type]}</span>



                    </button>

                ))}

            </div>

        </section>

    );

}