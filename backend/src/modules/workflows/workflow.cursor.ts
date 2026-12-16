import { Buffer } from "node:buffer";
import { z } from "zod";

import { AppError } from
    "../../common/errors/AppError.js";

import { resourceIdSchema } from
    "../../common/validation/common.schemas.js";

import type {
    WorkflowCursor,
    WorkflowStatus
} from "./workflow.repository.js";


const MAX_CURSOR_LENGTH = 1024;


const cursorPayloadSchema = z.strictObject({
    version: z.literal(1),
    scope: z.literal("workflows"),

    ownerId: resourceIdSchema,

    status: z.enum([
        "DRAFT",
        "READY"
    ]).nullable(),

    updatedAt: z.string().min(1).max(40),

    id: resourceIdSchema
});


function invalidCursor(): AppError {

    return new AppError(
        400,
        "INVALID_CURSOR",
        "Invalid workflow pagination cursor"
    );

}


export function encodeWorkflowCursor(
    cursor: WorkflowCursor,
    ownerId: string,
    status?: WorkflowStatus
): string {

    const payload = {
        version: 1,
        scope: "workflows",
        ownerId,
        status: status ?? null,
        updatedAt: cursor.updatedAt.toISOString(),
        id: cursor.id
    };

    return Buffer
        .from(JSON.stringify(payload), "utf8")
        .toString("base64url");

}


export function decodeWorkflowCursor(
    cursor: string,
    ownerId: string,
    status?: WorkflowStatus
): WorkflowCursor {

    if (
        cursor.length === 0 ||
        cursor.length > MAX_CURSOR_LENGTH ||
        !/^[A-Za-z0-9_-]+$/.test(cursor)
    ) {

        throw invalidCursor();

    }

    try {

        const decoded = Buffer.from(
            cursor,
            "base64url"
        );

        // Reject malformed or non-canonical encoding.
        if (
            decoded.toString("base64url") !== cursor
        ) {

            throw invalidCursor();

        }

        const payload: unknown = JSON.parse(
            decoded.toString("utf8")
        );

        const result =
            cursorPayloadSchema.safeParse(payload);

        if (!result.success) {

            throw invalidCursor();

        }

        const data = result.data;

        // Reject cursors from another owner or filter.
        if (
            data.ownerId !== ownerId ||
            data.status !== (status ?? null)
        ) {

            throw invalidCursor();

        }

        const updatedAt = new Date(
            data.updatedAt
        );

        if (
            !Number.isFinite(updatedAt.getTime()) ||
            updatedAt.toISOString() !== data.updatedAt
        ) {

            throw invalidCursor();

        }

        return {
            updatedAt,
            id: data.id
        };

    } catch {

        throw invalidCursor();

    }

}