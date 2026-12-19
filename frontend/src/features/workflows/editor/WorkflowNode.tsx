import { memo } from "react";

import {
    Handle,
    Position
} from "@xyflow/react";

import type { NodeProps } from "@xyflow/react";

import {
    Zap,
    Globe,
    Braces,
    GitBranch,
    Terminal
} from "lucide-react";

import {
    NODE_LABELS,
    UNASSIGNED_BRANCH_HANDLE
} from "./editor.model.ts";

import type { EditorNode } from "./editor.model.ts";


const NODE_ICONS = {
    trigger: Zap,
    http: Globe,
    transform: Braces,
    condition: GitBranch,
    output: Terminal
};


type WorkflowNodeProps = Pick<
    NodeProps<EditorNode>,
    "data" | "selected" | "isConnectable"
>;


function WorkflowNode({
    data,
    selected,
    isConnectable
}: WorkflowNodeProps) {

    const node = data.workflowNode;

    const Icon = NODE_ICONS[node.type];

    return (

        <div className={
            "ff-node ff-node--" + node.type +
            (selected ? " ff-node--selected" : "")
        }>

            <Handle
                type="target"
                position={Position.Left}
                isConnectable={
                    isConnectable &&
                    node.type !== "trigger"
                }
                className={
                    node.type === "trigger"
                        ? "ff-hidden-handle"
                        : ""
                }
            />

            <div className="ff-node-heading">

                <div className="ff-node-icon">

                    <Icon
                        size={21}
                        aria-hidden="true"
                    />

                </div>

                <div className="ff-node-text">

                    <strong title={node.label}>
                        {node.label}
                    </strong>

                    <span>
                        {NODE_LABELS[node.type]}
                    </span>

                </div>

            </div>


            {node.type === "condition" ? (

                <div className="ff-branch-ports">

                    <div className="ff-branch-true">

                        True

                        <Handle
                            id="true"
                            type="source"
                            position={Position.Right}
                            isConnectable={isConnectable}
                        />

                    </div>


                    <div className="ff-branch-false">

                        False

                        <Handle
                            id="false"
                            type="source"
                            position={Position.Right}
                            isConnectable={isConnectable}
                        />

                    </div>


                    <Handle
                        id={UNASSIGNED_BRANCH_HANDLE}
                        type="source"
                        position={Position.Right}
                        isConnectable={false}
                        className="ff-hidden-handle"
                    />

                </div>

            ) : (

                <Handle
                    type="source"
                    position={Position.Right}
                    isConnectable={
                        isConnectable &&
                        node.type !== "output"
                    }
                    className={
                        node.type === "output"
                            ? "ff-hidden-handle"
                            : ""
                    }
                />

            )}

        </div>

    );

}


export default memo(WorkflowNode);