export interface ErrorDetail {
    code: string;
    message: string;
    path?: string;
    nodeId?: string;
}

export class AppError extends Error {

    constructor(
        public readonly statusCode: number,
        public readonly code: string,
        message: string,
        public readonly errors?: ErrorDetail[]
    ) {
        super(message);

        this.name = "AppError";
    }
}