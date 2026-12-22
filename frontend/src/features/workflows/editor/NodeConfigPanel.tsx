import { useId, useState } from "react";
import type { FormEvent } from "react";

import {
    X, PanelRightClose, Settings2,
    Check,
    RotateCcw,
    CircleAlert
} from "lucide-react";

import type {
    DraftWorkflowNode
} from "../workflow.definition.ts";

import {
    createNodeConfigForm,
    parseNodeConfig
} from "./editor.config.ts";

import type {
    NodeConfigForm,
    ValueType
} from "./editor.config.ts";

import { EditorRuleError } from "./editor.operations.ts";

import NodeIcon from "./NodeIcon";
import { NODE_LABELS } from "./editor.model.ts";


interface NodeConfigPanelProps {

    node: DraftWorkflowNode;
    close?: () => void;
    draft?: {
        value: NodeConfigForm | null;
        change: (value: NodeConfigForm | null) => void;
    };

    onApply: (
        nodeId: string,
        form: NodeConfigForm
    ) => void;

}


const operators = [

    { value: "eq", label: "Equals" },

    { value: "neq", label: "Does not equal" },

    { value: "gt", label: "Greater than" },

    { value: "gte", label: "Greater than or equal" },

    { value: "lt", label: "Less than" },

    { value: "lte", label: "Less than or equal" }

];


export default function NodeConfigPanel({

    node,
    close,
    draft,
    onApply

}: NodeConfigPanelProps) {

    const panelId = useId();
    const [folded, setFolded] = useState(false);
    const [applied, setApplied] = useState(false);

    const [local, setLocal] = useState<NodeConfigForm | null>(null);
    const [error, setError] = useState<string | null>(null);
    const initial = createNodeConfigForm(node);
    const pending = draft ? draft.value : local;
    const form = pending ?? initial;
    const dirty = pending !== null;

    function setForm(next: NodeConfigForm) {
        const changed = (Object.keys(initial) as (keyof NodeConfigForm)[])
            .some(key => next[key] !== initial[key]);
        (draft?.change ?? setLocal)(changed ? next : null);
    }

    function update<K extends keyof NodeConfigForm>(

        field: K,

        value: NodeConfigForm[K]

    ) {

        setApplied(false);
        setForm({
            ...form,

            [field]: value

        });

        setError(null);

    }


    function reset() {

        setApplied(false);
        setForm(createNodeConfigForm(node));

        setError(null);

    }


    function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ) {

        event.preventDefault();

        try {

            const updated = parseNodeConfig(
                node,
                form
            );

            onApply(node.id, form);
            setApplied(true);

            if (draft) draft.change(null);
            else setForm(createNodeConfigForm(updated));

            setError(null);

        } catch (error) {

            setError(

                error instanceof EditorRuleError

                    ? error.message

                    : "Unable to apply node configuration."

            );

        }

    }


    if (folded) return <button type="button" className="icon-action ff-reopen" title="Open inspector"
        aria-label="Open inspector" onClick={() => setFolded(false)}><Settings2 /></button>;

    return (

        <aside
            className="ff-config-panel"
            aria-label="Node configuration"
        >

            <header className="ff-config-header">

                <NodeIcon type={node.type} />

                <div>

                    <h2>Node configuration</h2>

                    <p>{NODE_LABELS[node.type]}</p>
                    <p title={node.label}>{node.label}</p>

                </div>

                <button type="button" className="icon-action" title="Minimize inspector" aria-label="Minimize inspector"
                    onClick={() => setFolded(true)}><PanelRightClose size={18} /></button>
                {close && <button type="button" className="icon-action" aria-label="Close inspector" onClick={close}><X size={18} /></button>}
            </header>


            <form
                className="ff-config-form"
                onSubmit={handleSubmit}
                noValidate
            >

                {error && (

                    <div
                        className="auth-alert"
                        role="alert"
                    >

                        <CircleAlert
                            size={17}
                            aria-hidden="true"
                        />

                        <span>{error}</span>

                    </div>

                )}


                <label className="ff-config-field">

                    <span>Node label</span>

                    <input

                        value={form.label}

                        maxLength={100}

                        onChange={event =>
                            update("label", event.target.value)
                        }

                    />

                </label>


                {node.type === "trigger" && (

                    <div className="ff-config-field">

                        <label htmlFor={`${panelId}-mode`}>Trigger mode</label>

                        <input
                            id={`${panelId}-mode`}
                            aria-describedby={`${panelId}-mode-description`}
                            value="Manual"
                            readOnly
                        />

                        <small id={`${panelId}-mode-description`}>
                            Starts when the user runs the workflow.
                        </small>

                    </div>

                )}


                {node.type === "http" && (

                    <>

                        <label className="ff-config-field">

                            <span>HTTP method</span>

                            <input value="GET" readOnly />

                        </label>


                        <div className="ff-config-field">

                            <label htmlFor={`${panelId}-url`}>Request URL</label>

                            <input
                                id={`${panelId}-url`}
                                aria-describedby={`${panelId}-url-description`}

                                type="url"

                                value={form.url}

                                placeholder="https://dummyjson.com/products/1"

                                autoComplete="off"

                                spellCheck={false}

                                onChange={event =>
                                    update("url", event.target.value)
                                }

                            />

                            <small id={`${panelId}-url-description`}>
                                Only approved DummyJSON product
                                endpoints are supported.
                            </small>

                        </div>


                        <div className="ff-config-field">

                            <label htmlFor={`${panelId}-timeout`}>Timeout (ms)</label>

                            <input
                                id={`${panelId}-timeout`}
                                aria-describedby={`${panelId}-timeout-description`}

                                type="number"

                                min={100}

                                max={10000}

                                step={1}

                                value={form.timeoutMs}

                                placeholder="5000"

                                onChange={event =>
                                    update("timeoutMs", event.target.value)
                                }

                            />

                            <small id={`${panelId}-timeout-description`}>
                                Between 100 and 10000 milliseconds.
                            </small>

                        </div>


                        <label className="ff-config-checkbox">

                            <input

                                type="checkbox"

                                checked={form.acceptJson}

                                onChange={event =>
                                    update("acceptJson", event.target.checked)
                                }

                            />

                            Accept application/json

                        </label>

                    </>

                )}


                {node.type === "transform" && (

                    <>

                        <label className="ff-config-field">

                            <span>Operation</span>

                            <input value="Select fields" readOnly />

                        </label>


                        <div className="ff-config-field">

                            <label htmlFor={`${panelId}-fields`}>Fields to extract</label>

                            <textarea
                                id={`${panelId}-fields`}
                                aria-describedby={`${panelId}-fields-description`}

                                rows={4}

                                value={form.fields}

                                placeholder="id, title, price"

                                spellCheck={false}

                                onChange={event =>
                                    update("fields", event.target.value)
                                }

                            />

                            <small id={`${panelId}-fields-description`}>
                                Enter up to 50 unique top-level
                                field names separated by commas.
                            </small>

                        </div>

                    </>

                )}


                {node.type === "condition" && (

                    <>

                        <label className="ff-config-field">

                            <span>Field name</span>

                            <input

                                value={form.field}

                                placeholder="price"

                                spellCheck={false}

                                onChange={event =>
                                    update("field", event.target.value)
                                }

                            />

                        </label>


                        <label className="ff-config-field">

                            <span>Comparison operator</span>

                            <select

                                value={form.operator}

                                onChange={event =>
                                    update("operator", event.target.value)
                                }

                            >

                                <option value="">
                                    Select operator
                                </option>

                                {operators.map(operator => (

                                    <option
                                        key={operator.value}
                                        value={operator.value}
                                    >

                                        {operator.label}

                                    </option>

                                ))}

                            </select>

                        </label>


                        <label className="ff-config-field">

                            <span>Value type</span>

                            <select

                                value={form.valueType}

                                onChange={event => {

                                    const valueType =
                                        event.target.value as ValueType;

                                    setApplied(false);
        setForm({
                                        ...form,
                                        valueType,

                                        value: valueType === "boolean"
                                            ? "true"
                                            : ""

                                    });

                                    setError(null);

                                }}

                            >

                                <option value="unset">
                                    Not configured
                                </option>

                                <option value="string">Text</option>

                                <option value="number">Number</option>

                                <option value="boolean">Boolean</option>

                                <option value="null">Null</option>

                            </select>

                        </label>


                        {(
                            form.valueType === "string" ||
                            form.valueType === "number"
                        ) && (

                            <label className="ff-config-field">

                                <span>Comparison value</span>

                                <input

                                    type="text"

                                    inputMode={
                                        form.valueType === "number"
                                            ? "decimal"
                                            : "text"
                                    }

                                    value={form.value}

                                    maxLength={2000}

                                    onChange={event =>
                                        update("value", event.target.value)
                                    }

                                />

                            </label>

                        )}


                        {form.valueType === "boolean" && (

                            <label className="ff-config-field">

                                <span>Comparison value</span>

                                <select

                                    value={form.value}

                                    onChange={event =>
                                        update("value", event.target.value)
                                    }

                                >

                                    <option value="true">True</option>

                                    <option value="false">False</option>

                                </select>

                            </label>

                        )}


                        <p className="ff-config-hint">

                            Ordered comparisons require a numeric value.

                        </p>

                    </>

                )}


                {node.type === "output" && (

                    <div className="ff-config-field">

                        <label htmlFor={`${panelId}-message`}>Output message</label>

                        <textarea
                            id={`${panelId}-message`}
                            aria-describedby={`${panelId}-message-description`}

                            rows={5}

                            value={form.message}

                            maxLength={2000}

                            placeholder="Workflow completed successfully."

                            onChange={event =>
                                update("message", event.target.value)
                            }

                        />

                        <small id={`${panelId}-message-description`}>
                            {form.message.length}/2000 characters
                        </small>

                    </div>

                )}


                <div
                    className="ff-config-status"
                    role="status"
                >

                    {dirty
                        ? "Unapplied configuration changes"
                        : applied ? "Configuration updated" : "Configuration up to date"}

                </div>


                <div className="ff-config-actions">

                    <button

                        type="button"

                        className="workflow-secondary-button"

                        disabled={!dirty}

                        onClick={reset}

                    >

                        <RotateCcw size={15} aria-hidden="true" />

                        Reset

                    </button>


                    <button

                        type="submit"

                        className="ff-config-apply"

                        disabled={!dirty}

                    >

                        <Check size={17} aria-hidden="true" />

                        Apply changes

                    </button>

                </div>


                <p className="ff-config-hint">

                    Apply changes to update the graph, or reset to the last applied values.

                </p>

            </form>

        </aside>

    );

}
