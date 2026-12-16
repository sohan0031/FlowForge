import { readFileSync, statSync } from "node:fs";

import { AppError } from
    "../../common/errors/AppError.js";


// PASSWORD BLOCKLIST CONFIGURATION

const BLOCKLIST_URL = new URL(

    "../../../resources/passwords/common-passwords.txt",

    import.meta.url

);

const MAX_BLOCKLIST_BYTES = 2 * 1024 * 1024;

const MIN_BLOCKLIST_ENTRIES = 90000;

const MIN_PASSWORD_LENGTH = 15;


// NORMALIZE FOR SCREENING ONLY

function normalizeForScreening(
    value: string
): string {

    return value.trim().toLowerCase();

}


// LOAD THE LOCAL PASSWORD DATASET

function loadCommonPasswords(): ReadonlySet<string> {

    const metadata = statSync(BLOCKLIST_URL);

    if (
        !metadata.isFile() ||
        metadata.size > MAX_BLOCKLIST_BYTES
    ) {

        throw new Error(
            "Invalid common password dataset"
        );

    }

    const content = readFileSync(
        BLOCKLIST_URL,
        "utf8"
    ).replace(/^\uFEFF/, "");


    const lines = content
        .split(/\r?\n/)
        .filter(line => line.length > 0);


    if (lines.length < MIN_BLOCKLIST_ENTRIES) {

        throw new Error(
            "Common password dataset is incomplete"
        );

    }


    // Short passwords are already rejected by
    // the registration password schema.

    const passwords = new Set<string>();

    for (const line of lines) {

        const normalized =
            normalizeForScreening(line);

        if (
            Array.from(normalized).length >=
                MIN_PASSWORD_LENGTH
        ) {

            passwords.add(normalized);

        }

    }

    return passwords;

}


// LOAD ONCE PER PROCESS

const commonPasswords = loadCommonPasswords();


// APPLICATION-SPECIFIC PASSWORD BLOCKLIST

const applicationPasswords = new Set([

    "flowforgepassword",

    "flowforgepassword123",

    "flowforge123456789",

    "flowforgeadmin123",

    "passwordpassword",

    "123456789012345",

    "12345678901234567890",

    "qwertyuiopasdfgh"

]);


// PASSWORD SCREENING CONTEXT

export interface PasswordScreeningContext {

    name: string;

    email: string;

}


// CHECK REGISTRATION PASSWORD

export function assertAcceptablePassword(

    password: string,

    context: PasswordScreeningContext

): void {

    const candidate =
        normalizeForScreening(password);

    const normalizedName =
        normalizeForScreening(context.name);

    const normalizedEmail =
        normalizeForScreening(context.email);

    const emailPrefix =
        normalizedEmail.split("@")[0] ?? "";


    const expectedPasswords = new Set([

        normalizedName,

        normalizedName.replace(/\s+/g, ""),

        normalizedEmail,

        emailPrefix

    ]);


    // Reject passwords made of one repeated character.

    const repeatedCharacter =
        new Set(Array.from(candidate)).size <= 1;


    const rejected =

        commonPasswords.has(candidate) ||

        applicationPasswords.has(candidate) ||

        expectedPasswords.has(candidate) ||

        repeatedCharacter;


    if (rejected) {

        throw new AppError(

            400,

            "WEAK_PASSWORD",

            "Choose a less common or more unpredictable password"

        );

    }

}