import { z } from "zod";
import { invalidApiResponse } from "../../services/api";
import { executionStatusSchema } from "../executions/execution.schemas";
import { draftWorkflowDefinitionSchema } from "./workflow.definition";

const count = z.int().nonnegative();
const name = z.string().min(1).max(150);
const schema = z.object({
    workflows: count, executions: count, completed: count, failed: count,
    featured: z.object({
        id: z.uuid(), name, description: z.string().nullable(), updatedAt: z.iso.datetime(),
        status: z.enum(["READY","DRAFT"]), definition: draftWorkflowDefinitionSchema
    }).nullable(),
    recent: z.array(z.object({
        id: z.uuid(), status: executionStatusSchema, createdAt: z.iso.datetime(),
        origin: z.enum(["MANUAL","WEBHOOK","SCHEDULED"]), workflow: z.object({ name })
    })).max(4)
}).refine(d => d.completed + d.failed <= d.executions &&
    d.recent.length === Math.min(4,d.executions) && Boolean(d.workflows) === Boolean(d.featured));

export type Dashboard = z.infer<typeof schema>;
export function decodeDashboard(value: unknown) {
    const result = schema.safeParse(value);
    if (!result.success) throw invalidApiResponse();
    return result.data;
}
