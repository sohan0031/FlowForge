import type {
    DraftWorkflowDefinition
} from "./workflow.definition.ts";


export type {

    DraftWorkflowDefinition,

    DraftWorkflowNode,

    WorkflowEdge,

    SaveWorkflowInput,

    WorkflowValidationIssue,

    WorkflowValidationResult,
    UpdateWorkflowInput 

} from "./workflow.definition.ts";


export type WorkflowStatus =
    "DRAFT" | "READY";


export interface WorkflowSummary {

    id: string;

    name: string;

    description: string | null;

    status: WorkflowStatus;

    createdAt: string;

    updatedAt: string;

}


export interface WorkflowDetail
    extends WorkflowSummary {

    ownerId: string;

    version: number;

    definition: DraftWorkflowDefinition;

}


export interface WorkflowPage {

    items: WorkflowSummary[];

    nextCursor: string | null;

}


export interface ListWorkflowOptions {

    limit?: number;

    status?: WorkflowStatus;

    cursor?: string;

}