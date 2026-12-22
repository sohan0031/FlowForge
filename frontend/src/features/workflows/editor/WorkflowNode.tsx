import { sameValue } from "./editor.equal";
import { memo } from "react";

import {
    Handle,
    Position
} from "@xyflow/react";

import type { NodeProps } from "@xyflow/react";

import NodeIcon from "./NodeIcon";
import { nodeSummary } from "./layout";
import {
    NODE_LABELS,
    UNASSIGNED_BRANCH_HANDLE
} from "./editor.model.ts";

import type { EditorNode } from "./editor.model.ts";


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

                <NodeIcon type={node.type} />
                <span>{NODE_LABELS[node.type]}</span>
                {data.invalid && <b>Check node</b>}
            </div>
            <strong title={node.label}>{node.label}</strong>
            <p>{node.type === "http" && node.config.method && node.config.url
                ? <><span className="ff-method">{node.config.method}</span>{nodeSummary(node).replace(/^GET /,"")}</>
                : nodeSummary(node)}</p>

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


// Movement is owned by React Flow's wrapper. The card only depends on visible content.
export default memo(WorkflowNode, (a,b) =>
    a.selected === b.selected && a.isConnectable === b.isConnectable &&
    a.data.invalid === b.data.invalid && a.data.workflowNode.type === b.data.workflowNode.type &&
    a.data.workflowNode.label === b.data.workflowNode.label &&
    sameValue(a.data.workflowNode.config,b.data.workflowNode.config));