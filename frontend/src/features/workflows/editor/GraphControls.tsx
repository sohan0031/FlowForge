import { Link2 } from "lucide-react";
import type { DraftWorkflowDefinition, DraftWorkflowNode } from "../workflow.types.ts";
import type { EditorSelection } from "./WorkflowCanvas";
import type { GraphConnection } from "./editor.operations.ts";

// Native form controls offer the same graph operations without pointer gestures.
export default function GraphControls({ definition, selection, selectedNode, onSelect, onConnect }: {
    definition: DraftWorkflowDefinition;
    selection: EditorSelection;
    selectedNode?: DraftWorkflowNode;
    onSelect: (selection: EditorSelection) => void;
    onConnect: (connection: GraphConnection) => void;
}) {
    const names = new Map(definition.nodes.map((node, i) => [node.id, (i + 1) + ". " + node.label]));
    const name = (id: string) => names.get(id) ?? id;
    return (
        <div className="ff-actions">
            <label className="ff-picker"><span className="sr">Choose element</span>
                <select value={selectedNode ? "node:" + selectedNode.id :
                    selection.edgeIds.length === 1 && !selection.nodeIds.length ? "edge:" + selection.edgeIds[0] : ""}
                    onChange={event => {
                        const value = event.target.value;
                        onSelect({
                            nodeIds: value.startsWith("node:") ? [value.slice(5)] : [],
                            edgeIds: value.startsWith("edge:") ? [value.slice(5)] : []
                        });
                    }}>
                    <option value="">Choose element</option>
                    {definition.nodes.map((node, i) =>
                        <option key={"node:" + node.id} value={"node:" + node.id}>{i + 1}. {node.label}</option>)}
                    {definition.edges.map(edge =>
                        <option key={"edge:" + edge.id} value={"edge:" + edge.id}>
                            {name(edge.source)} → {name(edge.target)} {edge.branch}
                        </option>)}
                </select>
            </label>
            {(!selectedNode || selectedNode.type === "output") && <button type="button" title="Select a source node first" disabled><Link2 />Connect</button>}
            {selectedNode && selectedNode.type !== "output" && (
                <form className="ff-actions" key={selectedNode.id} onSubmit={event => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    onConnect({ source: selectedNode.id, target: String(data.get("target")),
                        sourceHandle: data.get("branch")?.toString() });
                }}>
                    {selectedNode.type === "condition" &&
                        <label><span className="sr">Branch</span><select name="branch">
                            <option value="true">True</option>
                            <option value="false">False</option>
                        </select></label>}
                    <label><span className="sr">Connect to</span><select name="target" required defaultValue="">
                        <option value="" disabled>Choose target</option>
                        {definition.nodes.map((node, i) =>
                            node.id !== selectedNode.id && node.type !== "trigger" &&
                            <option key={node.id} value={node.id}>{i + 1}. {node.label}</option>)}
                    </select></label>
                    <button aria-label="Connect"><Link2 /><span>Connect</span></button>
                </form>
            )}
        </div>
    );
}
