import { useCallback, useEffect, useReducer } from "react";
import { Trash2 } from "lucide-react";
import type { SelectionChange } from "@xyflow/react";

import type { WorkflowDetail } from "../workflow.types.ts";
import type { DraftWorkflowDefinition } from "../workflow.definition.ts";
import type { WorkflowNodeType } from "./editor.model.ts";

import {
    addDraftNode,
    moveDraftNodes,
    connectDraftNodes,
    removeDraftElements,
    EditorRuleError
} from "./editor.operations.ts";

import type { GraphConnection } from "./editor.operations.ts";

import NodePalette from "./NodePalette";
import WorkflowCanvas from "./WorkflowCanvas";
import type { EditorSelection } from "./WorkflowCanvas";

import NodeConfigPanel from "./NodeConfigPanel";

import { configureDraftNode } from "./editor.config.ts";

import type { NodeConfigForm } from "./editor.config.ts";


type NodeMoves = Parameters<typeof moveDraftNodes>[1];

type SessionState = {
    definition: DraftWorkflowDefinition;
    selection: EditorSelection;
    error: string | null;
};

type Action =
    | {
        type: "add";
        nodeType: WorkflowNodeType;
        id: string;
    }
    | {
        type: "move";
        updates: NodeMoves;
    }
    | {
        type: "connect";
        connection: GraphConnection;
        id: string;
    }
    | {
        type: "remove";
        nodeIds: readonly string[];
        edgeIds: readonly string[];
    }
    | {
        type: "select";
        kind: "nodeIds" | "edgeIds";
        changes: readonly SelectionChange[];
    }
| {
    type: "configure";
    nodeId: string;
    form: NodeConfigForm;
}
| {
    type: "error";
    message: string | null;
};


function nextNodePosition(
    definition: DraftWorkflowDefinition
) {

    for (let i = 0; i < 500; i++) {

        const position = {
            x: 80 + (i % 4) * 300,
            y: 80 + Math.floor(i / 4) * 180
        };

        const occupied = definition.nodes.some(node =>
            Math.abs(node.position.x - position.x) < 270 &&
            Math.abs(node.position.y - position.y) < 160
        );

        if (!occupied) return position;

    }

    throw new EditorRuleError(
        "No free node position was found."
    );

}


function sessionReducer(
    state: SessionState,
    action: Action
): SessionState {

    if (action.type === "error") {

        return {
            ...state,
            error: action.message
        };

    }


    if (action.type === "select") {

        const items = action.kind === "nodeIds"
            ? state.definition.nodes
            : state.definition.edges;

        const available = new Set(
            items.map(item => item.id)
        );

        const selected = new Set(
            state.selection[action.kind]
        );

        for (const change of action.changes) {

            if (change.selected && available.has(change.id)) {

                selected.add(change.id);

            } else {

                selected.delete(change.id);

            }

        }

        return {
            ...state,
            selection: {
                ...state.selection,
                [action.kind]: [...selected]
            }
        };

    }


    try {

        let definition: DraftWorkflowDefinition;

        let selection = state.selection;


        switch (action.type) {

            case "configure":

    definition = configureDraftNode(
        state.definition,
        action.nodeId,
        action.form
    );

    break;

            case "add":

                definition = addDraftNode(
                    state.definition,
                    action.nodeType,
                    nextNodePosition(state.definition),
                    action.id
                );

                break;


            case "move":

                definition = moveDraftNodes(
                    state.definition,
                    action.updates
                );

                break;


            case "connect":

                definition = connectDraftNodes(
                    state.definition,
                    action.connection,
                    action.id
                );

                break;


            case "remove":

                definition = removeDraftElements(
                    state.definition,
                    action.nodeIds,
                    action.edgeIds
                );

                selection = {

                    nodeIds: state.selection.nodeIds.filter(id =>
                        definition.nodes.some(node => node.id === id)
                    ),

                    edgeIds: state.selection.edgeIds.filter(id =>
                        definition.edges.some(edge => edge.id === id)
                    )

                };

                break;

        }

        return {
            definition,
            selection,
            error: null
        };

    } catch (error) {

        return {

            ...state,

            error: error instanceof EditorRuleError

                ? error.message

                : "Unable to update the workflow draft."

        };

    }

}


export default function WorkflowEditorSession({
    workflow
}: { workflow: WorkflowDetail }) {

    const [state, dispatch] = useReducer(sessionReducer, {
        definition: workflow.definition,
        selection: {
            nodeIds: [],
            edgeIds: []
        },
        error: null
    });

    const dirty = state.definition !== workflow.definition;

    const selectedCount =
        state.selection.nodeIds.length +
        state.selection.edgeIds.length;

    const selectedNode =

    state.selection.nodeIds.length === 1 &&
    state.selection.edgeIds.length === 0

        ? state.definition.nodes.find(
            node => node.id === state.selection.nodeIds[0]
        )

        : undefined;


    useEffect(() => {

        if (!dirty) return;

        function warnBeforeUnload(event: BeforeUnloadEvent) {

            event.preventDefault();

            event.returnValue = "";

        }

        window.addEventListener(
            "beforeunload",
            warnBeforeUnload
        );

        return () => window.removeEventListener(
            "beforeunload",
            warnBeforeUnload
        );

    }, [dirty]);


    const handleMove = useCallback(
        (updates: NodeMoves) => {

            dispatch({ type: "move", updates });

        },
        []
    );


    const handleSelectionChange = useCallback((
        kind: "nodeIds" | "edgeIds",
        changes: readonly SelectionChange[]
    ) => {

        dispatch({
            type: "select",
            kind,
            changes
        });

    }, []);


    const handleRemove = useCallback((
        nodeIds: readonly string[],
        edgeIds: readonly string[]
    ) => {

        dispatch({
            type: "remove",
            nodeIds,
            edgeIds
        });

    }, []);


    function handleConnect(connection: GraphConnection) {

        dispatch({
            type: "connect",
            connection,
            id: crypto.randomUUID()
        });

    }


    function handleAdd(nodeType: WorkflowNodeType) {

        dispatch({
            type: "add",
            nodeType,
            id: crypto.randomUUID()
        });

    }


    return (

        <>

            <header className="workspace-page-header">

                <div>

                    <h1>{workflow.name}</h1>

                    <p>
                        {state.definition.nodes.length} nodes

                        {" · "}

                        {state.definition.edges.length} connections
                    </p>

                </div>

                <span className="ff-edit-status" role="status">

                    {dirty
                        ? "Unsaved changes"
                        : "Local editing"}

                </span>

            </header>


            <p className="ff-local-note">

                Saving is not available yet.
                Leaving this page discards local changes.

            </p>


            <NodePalette
                definition={state.definition}
                onAdd={handleAdd}
            />


            <div className="ff-editor-toolbar">

                <span role="status">
                    {selectedCount} selected
                </span>

                <button
                    type="button"
                    className="workflow-secondary-button ff-delete-selection"
                    disabled={selectedCount === 0}
                    onClick={() => handleRemove(
                        state.selection.nodeIds,
                        state.selection.edgeIds
                    )}
                >

                    <Trash2 size={17} aria-hidden="true" />

                    Delete selected

                </button>

            </div>


            {state.error && (

                <div className="auth-alert" role="alert">
                    {state.error}
                </div>

            )}


            <div className={

    selectedNode

        ? "ff-editor-body ff-editor-body--configured"

        : "ff-editor-body"

}>

    <WorkflowCanvas

        definition={state.definition}

        onMoveNodes={handleMove}

        selection={state.selection}

        onSelectionChange={handleSelectionChange}

        onConnect={handleConnect}

        onRemove={handleRemove}

        onConnectionError={message =>
            dispatch({ type: "error", message })
        }

    />


    {selectedNode && (

        <NodeConfigPanel

            key={selectedNode.id}

            node={selectedNode}

            onApply={(nodeId, form) =>

                dispatch({

                    type: "configure",

                    nodeId,

                    form

                })

            }

        />

    )}

</div>

        </>

    );

}