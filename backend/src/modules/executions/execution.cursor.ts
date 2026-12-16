import { Buffer } from "node:buffer";

import { z } from "zod";

import { AppError } from
    "../../common/errors/AppError.js";

import {
    resourceIdSchema
} from "../../common/validation/common.schemas.js";

import {
    executionStatusSchema
} from "./execution.schemas.js";

import type {
    ExecutionStatus
} from "./execution.schemas.js";


export interface ExecutionCursor {

    createdAt: Date;
    id: string;

}


const MAX_CURSOR_LENGTH = 1024;


const payloadSchema = z.strictObject({

    version: z.literal(1),

    scope: z.literal("executions"),

    ownerId: resourceIdSchema,

    workflowId: resourceIdSchema,

    status: executionStatusSchema.nullable(),

    createdAt: z.string().min(1).max(40),

    id: resourceIdSchema

});


function invalidCursor(): AppError {

    return new AppError(
        400,
        "INVALID_CURSOR",
        "Invalid execution pagination cursor"
    );

}


// ==========================================
// ENCODE CURSOR
// ==========================================

export function encodeExecutionCursor(

    cursor: ExecutionCursor,

    ownerId: string,

    workflowId: string,

    status?: ExecutionStatus

): string {

    return Buffer.from(

        JSON.stringify({

            version: 1,

            scope: "executions",

            ownerId,

            workflowId,

            status: status ?? null,

            createdAt: cursor.createdAt.toISOString(),

            id: cursor.id

        }),

        "utf8"

    ).toString("base64url");

}


// ==========================================
// DECODE CURSOR
// ==========================================

export function decodeExecutionCursor(

    cursor: string,

    ownerId: string,

    workflowId: string,

    status?: ExecutionStatus

): ExecutionCursor {

    if (

        cursor.length === 0 ||

        cursor.length > MAX_CURSOR_LENGTH ||

        !/^[A-Za-z0-9_-]+$/.test(cursor)

    ) {

        throw invalidCursor();

    }


    try {

        const bytes = Buffer.from(
            cursor,
            "base64url"
        );

        if (
            bytes.toString("base64url") !== cursor
        ) {

            throw invalidCursor();

        }


        const payload: unknown =
            JSON.parse(bytes.toString("utf8"));


        const result =
            payloadSchema.safeParse(payload);


        if (!result.success) {

            throw invalidCursor();

        }


        const data = result.data;


        if (

            data.ownerId !== ownerId ||

            data.workflowId !== workflowId ||

            data.status !== (status ?? null)

        ) {

            throw invalidCursor();

        }


        const createdAt = new Date(
            data.createdAt
        );


        if (

            !Number.isFinite(createdAt.getTime()) ||

            createdAt.toISOString() !== data.createdAt

        ) {

            throw invalidCursor();

        }


        return {

            createdAt,

            id: data.id

        };

    } catch {

        throw invalidCursor();

    }

}