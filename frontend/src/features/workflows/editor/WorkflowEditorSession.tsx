import TriggerManager from "./TriggerManager";
import RunWorkflowButton from "./RunWorkflowButton";
import GraphControls from "./GraphControls";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Link, useBlocker, useOutletContext } from "react-router";
import type { RefObject } from "react";
import { useAuth } from "../../auth/auth.context.ts";
import { useWorkflowPersistence } from "./useWorkflowPersistence.ts";
import EditorDialog from "./EditorDialog";
import { Trash2, Save, Cloud, CircleCheck, History, Ellipsis } from "lucide-react";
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
    | { type: "focus"; selection: EditorSelection }
    | { type: "restore"; definition: DraftWorkflowDefinition }
    | {
        type: "add";
        nodeType: WorkflowNodeType;
        position?: { x: number; y: number };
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
    | { type: "configure"; nodeId: string; form: NodeConfigForm }
    | { type: "error"; message: string | null };


function nextNodePosition(
    definition: DraftWorkflowDefinition
) {

    for (let i = 0; i < 500; i++) {

        const position = {
            x: 80 + (i % 4) * 340,
            y: 80 + Math.floor(i / 4) * 222
        };

        const occupied = definition.nodes.some(node =>
            Math.abs(node.position.x - position.x) < 288 &&
            Math.abs(node.position.y - position.y) < 198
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

    if (action.type === "focus") return { ...state, selection: action.selection, error: null };

    if (action.type === "restore") {
        return { definition: action.definition, selection: { nodeIds: [], edgeIds: [] }, error: null };
    }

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
                definition = configureDraftNode(state.definition, action.nodeId, action.form);
                break;

            case "add":

                definition = addDraftNode(
                    state.definition,
                    action.nodeType,
                    action.position ?? nextNodePosition(state.definition),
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

    const [more, setMore] = useState(false);
    const [locate, setLocate] = useState<{id:string}>();
    const [pending, setPending] = useState<NodeConfigForm | null>(null);
    const [intent, setIntent] = useState<Action | "save" | "validate" | "reload" | null>(null);
    const [signOut, setSignOut] = useState(false);
    const [continued, setContinued] = useState(false);
    const controlsRef = useRef<HTMLDivElement>(null);
    const [generation, setGeneration] = useState(0);
    const { logout, expiresAt } = useAuth();
    const logoutGuardRef = useOutletContext<RefObject<(() => void) | null> | null>();
    const { saved, busy, dirty, error, conflict, validation, run } =
        useWorkflowPersistence(workflow, state.definition, !!pending, latest => {
            dispatch({ type: "restore", definition: latest.definition });
            setGeneration(value => value + 1);
            setPending(null);
        });

    const protect = dirty || busy === "Saving" || busy === "Reloading";
    const blocker = useBlocker(protect);
    const leaving = blocker.state === "blocked" || signOut;

    useEffect(() => {
        if (!logoutGuardRef || !protect) return;
        logoutGuardRef.current = () => setSignOut(true);
        return () => { logoutGuardRef.current = null; };
    }, [logoutGuardRef, protect]);

    const selectedCount =
        state.selection.nodeIds.length +
        state.selection.edgeIds.length;

    const selectedNode = selectedCount === 1
        ? state.definition.nodes.find(node => node.id === state.selection.nodeIds[0])
        : undefined;


    useEffect(() => {

        if (!protect) return;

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

    }, [protect]);


    const handleMove = useCallback(
        (updates: NodeMoves) => {

            dispatch({ type: "move", updates });

        },
        []
    );


    function request(action: Action | "save" | "validate") {
        setMore(false);
        if (pending) {
            setIntent(action);
        } else if (typeof action === "string") {
            void run(action);
        } else {
            dispatch(action);
        }
    }

    const leaveAttempt = useRef(0);

    function cancel() {
        leaveAttempt.current++;
        blocker.reset?.();
        setSignOut(false);
        setIntent(null);
    }

    function leave() {
        if (signOut) logout();
        else blocker.proceed?.();
    }

    async function resolve(apply: boolean) {
        let graph = state.definition;
        if (apply && pending && selectedNode) {
            try {
                graph = configureDraftNode(graph, selectedNode.id, pending);
                dispatch({ type: "configure", nodeId: selectedNode.id, form: pending });
            } catch (cause) {
                cancel();
                dispatch({ type: "error", message: cause instanceof EditorRuleError
                    ? cause.message : "Check the node configuration." });
                return;
            }
        }
        setPending(null);
        setIntent(null);
        if (leaving) {
            // The modal keeps the graph inert until the write settles.
            const attempt = ++leaveAttempt.current;
            const success = await run("save", graph);
            if (attempt !== leaveAttempt.current) return;
            if (success) leave();
            else cancel();
        } else if (typeof intent === "string") {
            await run(intent, graph);
        } else if (intent) dispatch(intent);
    }

    function handleRemove(nodeIds: readonly string[], edgeIds: readonly string[]) {
        request({ type: "remove", nodeIds, edgeIds });
    }

    function handleConnect(connection: GraphConnection) {

        dispatch({
            type: "connect",
            connection,
            id: crypto.randomUUID()
        });

    }


    function handleAdd(nodeType: WorkflowNodeType, position?: { x: number; y: number }) {

        dispatch({
            type: "add",
            nodeType,
            position,
            id: crypto.randomUUID()
        });

    }


    return (

        <>

            <header className="ff-head">
                <div className="ff-title">
                    <h1 title={saved.name}>{saved.name}</h1>
                    <span className={"pill " + saved.status} title="Last saved status">{saved.status === "READY" ? "Ready" : "Draft"}</span>
                    <div className="ff-edit-status" role="status">
                        <Cloud size={16} />
                        <span>{busy ? busy + "..." : dirty ? "Unsaved changes" : "Saved"}</span>
                        <span className="ff-version">v{saved.version}</span>
                        <span className="sr">Saved v{saved.version} · {saved.status}</span>
                    </div>
                </div>
                <div className="ff-secondary" onKeyDown={event => {
                    if (event.key === "Escape" && !event.currentTarget.querySelector("dialog[open]")) {
                        setMore(false);
                        event.currentTarget.querySelector("button")?.focus();
                    }
                }}>
                    <button className="icon-action" aria-label="More workflow actions" aria-expanded={more}
                        aria-controls="workflow-actions" onClick={() => setMore(!more)}><Ellipsis /></button>
                    <div id="workflow-actions" className={more ? "shown" : ""}>
                        <TriggerManager key={saved.id} id={saved.id} ready={saved.status === "READY" && !dirty && !busy && !conflict} />
                        <Link className="ff-history" to={"/executions?workflowId="+saved.id}>
                            <History size={20} /><span>Execution history</span>
                        </Link>
                    </div>
                </div>
                <button aria-label="Save workflow" title="Save workflow" disabled={!dirty || !!busy || conflict} onClick={() => request("save")}>
                    <Save size={18} /><span>Save</span>
                </button>
                <button className="ff-validate" title={dirty ? "Save and validate" : "Validate workflow"}
                    aria-label={dirty ? "Save and validate" : "Validate workflow"}
                    disabled={!!busy || conflict} onClick={() => request("validate")}>
                    <CircleCheck size={20} /><span>{dirty ? "Save and validate" : "Validate"}</span>
                </button>
                <RunWorkflowButton history={false} workflow={saved} disabled={dirty || !!busy || conflict} />
            </header>
            <div className="ff-notices">
            {dirty && expiresAt && (
                <p className="ff-local-note">Save before your session expires at{" "}
                    {new Date(expiresAt).toLocaleTimeString()}. Signing out clears local edits.</p>
            )}
            {error && <p className="auth-alert" role="alert">{error}</p>}
            {conflict && (
                <div className="ff-actions" role="alert">
                    <span>A newer server version exists. Local edits are preserved.
                        Reload the latest version before saving.</span>
                    {!continued && <button onClick={() => {
                        setContinued(true);
                        controlsRef.current?.querySelector("select")?.focus();
                    }}>Keep editing</button>}
                    <button disabled={!!busy} onClick={() => setIntent("reload")}>Reload latest version</button>
                </div>
            )}
            {validation && (
                <section role="status" className="ff-result">
                    <strong>{validation.valid ? "Workflow is ready" : "Draft needs attention"} · v{saved.version}</strong>
                    {!validation.valid && <ul>{validation.errors.map((issue, i) => {
                        const index = issue.path?.match(/^nodes[.](\d+)/)?.[1];
                        const id = issue.nodeId ?? (index && saved.definition.nodes[Number(index)]?.id);
                        const node = saved.definition.nodes.find(item => item.id === id);
                        return <li key={i}>{node && node.label + " (" + node.id + ") · "}
                            {issue.path && issue.path + " · "}{issue.message}
                            {node && <button onClick={() => {
                                request({type:"focus", selection:{nodeIds:[node.id],edgeIds:[]}});
                                setLocate({id:node.id});
                            }}>Locate {node.label}</button>}</li>;
                    })}</ul>}
                </section>
            )}

            </div>
            {leaving ? (
                <EditorDialog title={pending ? "Leave with unapplied node changes?" : "Leave the editor?"}
                    cancel={cancel}>
                    {busy ? <span role="status">{busy}…</span> : <>
                        <button disabled={conflict} onClick={() => void resolve(true)}>
                            {pending ? "Apply, save and leave" : "Save and leave"}
                        </button>
                        <button onClick={leave}>Discard and leave</button>
                    </>}
                </EditorDialog>
            ) : intent === "reload" ? (
                <EditorDialog title="Discard all local edits and unapplied fields?" cancel={cancel}>
                    <button onClick={() => { setIntent(null); setContinued(false); void run("reload"); }}>
                        Discard and reload
                    </button>
                </EditorDialog>
            ) : intent && (
                <EditorDialog title={typeof intent !== "string" && intent.type === "remove"
                    ? "Continue with deletion? Unapplied changes to deleted nodes will be lost."
                    : "Resolve unapplied node changes"} cancel={cancel}>
                    <button onClick={() => void resolve(true)}>Apply and continue</button>
                    <button onClick={() => void resolve(false)}>Discard and continue</button>
                </EditorDialog>
            )}

            <div className={"ff-stage" + (selectedNode ? " inspecting" : "")} ref={controlsRef} inert={busy === "Reloading"}>
                <NodePalette
                    definition={state.definition}
                    onAdd={handleAdd}
                />


                <div className="ff-tools ff-dock">
                <GraphControls
                    definition={state.definition}
                    selection={state.selection}
                    selectedNode={selectedNode}
                    onSelect={selection => {
                        request({ type: "focus", selection });
                        const id = selection.nodeIds[0];
                        if (id && !pending) setLocate({id});
                    }}
                    onConnect={handleConnect}
                />
                <div className="ff-editor-toolbar">

                    <span role="status">
                        {selectedCount} selected
                    </span>

                    <button
                        type="button"
                        title="Delete selected" className="ff-delete-selection"
                        disabled={selectedCount === 0}
                        onClick={() => handleRemove(
                            state.selection.nodeIds,
                            state.selection.edgeIds
                        )}
                    >

                        <Trash2 size={17} aria-hidden="true" />

                        <span className="sr">Delete selected</span>

                    </button>

                </div>


                </div>
                {state.error && (

                    <div className="auth-alert" role="alert">
                        {state.error}
                    </div>

                )}


                <div className={selectedNode ? "ff-editor-body ff-editor-body--configured" : "ff-editor-body"}>
                    <WorkflowCanvas
                        key={generation}
                        definition={state.definition}
                        locate={locate}
                        invalid={validation?.errors.flatMap(issue => {
                            const index = issue.path?.match(/^nodes[.](\d+)/)?.[1];
                            const id = issue.nodeId ?? (index && saved.definition.nodes[Number(index)]?.id);
                            return id ? [id] : [];
                        })}
                        onDropNode={handleAdd}
                        onMoveNodes={handleMove}
                        selection={state.selection}
                        onSelectionChange={(kind, changes) => request({ type: "select", kind, changes })}
                        onConnect={handleConnect}
                        onRemove={handleRemove}
                        onConnectionError={message => dispatch({ type: "error", message })}
                    />
                    {selectedNode && (
                        <NodeConfigPanel
                            key={selectedNode.id}
                            node={selectedNode}
                            close={() => request({type:"focus", selection:{nodeIds:[],edgeIds:[]}})}
                            draft={{ value: pending, change: value => {
                                setPending(value);
                                if (state.error) dispatch({ type: "error", message: null });
                            } }}
                            onApply={(nodeId, form) => dispatch({ type: "configure", nodeId, form })}
                        />
                    )}
                </div>
            </div>
        </>
    );
}