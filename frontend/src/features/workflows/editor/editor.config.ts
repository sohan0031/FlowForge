import { sameValue } from "./editor.equal.ts";
import {
    draftWorkflowNodeSchema
} from "../workflow.definition.ts";

import type {
    DraftWorkflowNode,
    DraftWorkflowDefinition
} from "../workflow.definition.ts";

import { EditorRuleError } from "./editor.operations.ts";

export type ValueType =
    "unset" | "string" | "number" | "boolean" | "null";

export interface NodeConfigForm {
    label: string;
    url: string;
    timeoutMs: string;
    acceptJson: boolean;
    fields: string;
    field: string;
    operator: string;
    valueType: ValueType;
    value: string;
    message: string;
}

export function createNodeConfigForm(
    node: DraftWorkflowNode
): NodeConfigForm {

    const form: NodeConfigForm = {
        label: node.label,
        url: "",
        timeoutMs: "",
        acceptJson: false,
        fields: "",
        field: "",
        operator: "",
        valueType: "unset",
        value: "",
        message: ""
    };

    switch (node.type) {

        case "http":
            form.url = node.config.url ?? "";
            form.timeoutMs =
                node.config.timeoutMs?.toString() ?? "";
            form.acceptJson =
                node.config.headers?.accept === "application/json";
            break;

        case "transform":
            form.fields =
                node.config.fields?.join(", ") ?? "";
            break;

        case "condition": {
            form.field = node.config.field ?? "";
            form.operator = node.config.operator ?? "";

            const value = node.config.value;

            if (value === null) {
                form.valueType = "null";
            } else if (
                typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean"
            ) {
                form.valueType =
                    typeof value === "string" ? "string" :
                    typeof value === "number" ? "number" :
                    "boolean";

                form.value = String(value);
            }

            break;
        }

        case "output":
            form.message = node.config.message ?? "";
            break;

        case "trigger":
            break;
    }

    return form;
}

function parseConditionValue(
    form: NodeConfigForm
): string | number | boolean | null | undefined {

    switch (form.valueType) {

        case "unset":
            return undefined;

        case "string":
            return form.value;

        case "null":
            return null;

        case "boolean":
            if (form.value === "true") return true;
            if (form.value === "false") return false;

            throw new EditorRuleError("Select true or false.");

        case "number": {
            const text = form.value.trim();
            const value = Number(text);

            if (
                !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
                !Number.isFinite(value)
            ) {
                throw new EditorRuleError(
                    "Enter a finite decimal number."
                );
            }

            return value;
        }
    }

    throw new EditorRuleError("Invalid condition value type.");
}

export function parseNodeConfig(
    node: DraftWorkflowNode,
    form: NodeConfigForm
): DraftWorkflowNode {

    let config: unknown;

    switch (node.type) {

        case "trigger":
            config = { mode: "manual" };
            break;

        case "http": {
            const timeout = form.timeoutMs.trim();

            if (
                timeout !== "" &&
                (
                    !/^\d+$/.test(timeout) ||
                    Number(timeout) < 100 ||
                    Number(timeout) > 10000
                )
            ) {
                throw new EditorRuleError(
                    "Timeout must be an integer between 100 and 10000 ms."
                );
            }

            config = {
                method: "GET",
                ...(form.url.trim()
                    ? { url: form.url.trim() }
                    : {}),
                ...(timeout
                    ? { timeoutMs: Number(timeout) }
                    : {}),
                ...(form.acceptJson
                    ? { headers: { accept: "application/json" } }
                    : {})
            };

            break;
        }

        case "transform":
            config = {
                operation: "select",
                ...(form.fields.trim()
                    ? {
                        fields: form.fields
                            .split(",")
                            .map(field => field.trim())
                    }
                    : {})
            };
            break;

        case "condition": {
            const value = parseConditionValue(form);

            if (
                value !== undefined &&
                ["gt", "gte", "lt", "lte"].includes(form.operator) &&
                typeof value !== "number"
            ) {
                throw new EditorRuleError(
                    "Ordered comparisons require a numeric value."
                );
            }

            config = {
                ...(form.field.trim()
                    ? { field: form.field.trim() }
                    : {}),
                ...(form.operator
                    ? { operator: form.operator }
                    : {}),
                ...(value !== undefined
                    ? { value }
                    : {})
            };

            break;
        }

        case "output":
            config = form.message === ""
                ? {}
                : { message: form.message };
            break;
    }

    const parsed = draftWorkflowNodeSchema.safeParse({
        ...node,
        label: form.label,
        config
    });

    if (!parsed.success) {

        const path =
            parsed.error.issues[0]?.path.join(".") ?? "";

        if (path === "label") {
            throw new EditorRuleError(
                "Enter a valid node label of 1–100 characters."
            );
        }

        if (path === "config.url") {
            throw new EditorRuleError(
                "Use an approved URL such as https://dummyjson.com/products/1."
            );
        }

        if (path.startsWith("config.fields")) {
            throw new EditorRuleError(
                "Enter up to 50 unique, valid field names separated by commas."
            );
        }

        if (path === "config.field") {
            throw new EditorRuleError(
                "Enter a valid top-level field name."
            );
        }

        if (path === "config.operator") {
            throw new EditorRuleError(
                "Select a valid comparison operator."
            );
        }

        if (
            path === "config.value" ||
            path === "config.message"
        ) {
            throw new EditorRuleError(
                "Text must contain at most 2000 characters and no invalid characters."
            );
        }

        throw new EditorRuleError(
            "Invalid node configuration."
        );
    }

    return parsed.data;
}

export function configureDraftNode(
    definition: DraftWorkflowDefinition,
    nodeId: string,
    form: NodeConfigForm
): DraftWorkflowDefinition {

    const current = definition.nodes.find(
        node => node.id === nodeId
    );

    if (!current) {
        throw new EditorRuleError(
            "The selected node no longer exists."
        );
    }

    const updated = parseNodeConfig(current, form);

    if (
        updated.label === current.label &&
        sameValue(updated.config, current.config)
    ) {
        return definition;
    }

    return {
        ...definition,
        nodes: definition.nodes.map(node =>
            node.id === nodeId ? updated : node
        )
    };
}