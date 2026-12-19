import {
    ApiError
} from "../../services/api.ts";

import {
    WORKFLOW_LIMITS,
    isPersistableWorkflowText
} from "./workflow.definition.ts";


export type WorkflowField =
    "name" | "description";


export type WorkflowFieldErrors =
    Partial<Record<WorkflowField, string>>;


export interface WorkflowMetadata {
    name: string;
    description: string;
}


export interface WorkflowFormFeedback {
    message: string;
    fields: WorkflowFieldErrors;
}


// Validate workflow metadata.

export function validateWorkflowMetadata(
    values: WorkflowMetadata
): WorkflowFieldErrors {

    const errors: WorkflowFieldErrors = {};

    const name = values.name.trim();

    const description = values.description.trim();


    if (!name) {

        errors.name = "Enter a workflow name.";

    } else if (
        name.length > WORKFLOW_LIMITS.MAX_NAME_LENGTH
    ) {

        errors.name =
            "Workflow names cannot exceed 150 characters.";

    } else if (!isPersistableWorkflowText(name)) {

        errors.name = "Enter a valid workflow name.";

    }


    if (
        description.length >
        WORKFLOW_LIMITS.MAX_DESCRIPTION_LENGTH
    ) {

        errors.description =
            "Descriptions cannot exceed 2000 characters.";

    } else if (!isPersistableWorkflowText(description)) {

        errors.description =
            "The description contains invalid characters.";

    }

    return errors;

}


// Normalize metadata before submitting it.

export function normalizeWorkflowMetadata(
    values: WorkflowMetadata
): {
    name: string;
    description: string | null;
} {

    return {

        name: values.name.trim(),

        description:

            values.description.trim() || null

    };

}


// Convert workflow API errors into form feedback.

export function getWorkflowFormFeedback(
    error: unknown
): WorkflowFormFeedback {

    const fields: WorkflowFieldErrors = {};

    if (!(error instanceof ApiError)) {

        return {
            message:
                "Something went wrong. Please try again.",
            fields
        };

    }


    for (const issue of error.issues) {

        if (
            issue.path === "name" ||
            issue.path === "description"
        ) {

            if (!fields[issue.path]) {

                fields[issue.path] = issue.message;

            }

        }

    }


    switch (error.code) {

        case "VALIDATION_ERROR":

            return {
                message:
                    Object.keys(fields).length > 0
                        ? "Please check the highlighted fields."
                        : "The workflow contains invalid data.",
                fields
            };

        case "WORKFLOW_VERSION_CONFLICT":

    return {

        message:
            "This workflow has changed since you opened it. Reload to view the latest version. Reloading will discard your unsaved edits.",

        fields

    };


        case "WORKFLOW_NOT_FOUND":

            return {
                message:
                    "This workflow is no longer available.",
                fields
            };


        case "REQUEST_TIMEOUT":
        case "NETWORK_ERROR":

            return {
                message:
                    "The request could not be confirmed. Check your workflow list before submitting again.",
                fields
            };


        default:

            return {
                message:
                    "Unable to complete the workflow request. Please try again.",
                fields
            };

    }

}