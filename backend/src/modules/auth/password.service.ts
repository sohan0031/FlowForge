import {
    randomBytes,
    scrypt,
    timingSafeEqual
} from "node:crypto";

import { Buffer } from "node:buffer";

import {
    AppError
} from "../../common/errors/AppError.js";


// PASSWORD HASHING POLICY

export const PASSWORD_POLICY = Object.freeze({

    algorithm: "scrypt",

    version: 1,

    N: 32768,

    r: 8,

    p: 3,

    saltBytes: 16,

    keyBytes: 32,

    maxMemoryBytes: 64 * 1024 * 1024,

    maxPasswordBytes: 1024,

    maxConcurrentOperations: 2

} as const);


// VERSIONED PASSWORD HASH FORMAT

const HASH_PREFIX =
    `scrypt$v${PASSWORD_POLICY.version}` +
    `$${PASSWORD_POLICY.N}` +
    `$${PASSWORD_POLICY.r}` +
    `$${PASSWORD_POLICY.p}`;

const HASH_PATTERN =
    /^scrypt\$v1\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{64})$/;


// DUMMY VALUES FOR INVALID OR MISSING HASHES

const DUMMY_SALT = Buffer.alloc(
    PASSWORD_POLICY.saltBytes
);

const DUMMY_HASH = Buffer.alloc(
    PASSWORD_POLICY.keyBytes
);


// CONCURRENCY CONTROL

let activeOperations = 0;


// PASSWORD INPUT VALIDATION

function isValidPasswordInput(
    password: string
): boolean {

    return (
        typeof password === "string" &&
        password.length > 0 &&
        Buffer.byteLength(password, "utf8") <=
            PASSWORD_POLICY.maxPasswordBytes
    );

}


// DERIVE PASSWORD KEY

async function deriveKey(
    password: string,
    salt: Buffer
): Promise<Buffer> {

    if (
        activeOperations >=
        PASSWORD_POLICY.maxConcurrentOperations
    ) {

        throw new AppError(

            503,

            "AUTHENTICATION_BUSY",

            "Authentication service is busy. Try again shortly."

        );

    }

    activeOperations++;

    try {

        return await new Promise<Buffer>(
            (resolve, reject) => {

                scrypt(

                    password,

                    salt,

                    PASSWORD_POLICY.keyBytes,

                    {
                        N: PASSWORD_POLICY.N,

                        r: PASSWORD_POLICY.r,

                        p: PASSWORD_POLICY.p,

                        maxmem:
                            PASSWORD_POLICY.maxMemoryBytes
                    },

                    (error, derivedKey) => {

                        if (error) {

                            reject(error);

                        } else {

                            resolve(derivedKey);

                        }

                    }

                );

            }
        );

    } finally {

        activeOperations--;

    }

}


// HASH PASSWORD

export async function hashPassword(
    password: string
): Promise<string> {

    if (!isValidPasswordInput(password)) {

        throw new AppError(

            400,

            "INVALID_PASSWORD",

            "Invalid password length"

        );

    }

    const salt = randomBytes(
        PASSWORD_POLICY.saltBytes
    );

    const derivedKey = await deriveKey(
        password,
        salt
    );

    return [

        HASH_PREFIX,

        salt.toString("hex"),

        derivedKey.toString("hex")

    ].join("$");

}


// VERIFY PASSWORD

export async function verifyPassword(

    password: string,

    storedHash: string | null | undefined

): Promise<boolean> {

    if (!isValidPasswordInput(password)) {

        return false;

    }

    const match =
        typeof storedHash === "string" &&
        storedHash.length <= 256

            ? HASH_PATTERN.exec(storedHash)

            : null;

    const saltHex = match?.[1];

    const hashHex = match?.[2];

    const validStoredHash =

        match !== null &&

        match[0] === storedHash &&

        saltHex !== undefined &&

        hashHex !== undefined;


    // Perform equivalent hashing work even when
    // an account is missing or has a disabled hash.

    const salt = validStoredHash && saltHex

        ? Buffer.from(saltHex, "hex")

        : DUMMY_SALT;


    const expectedKey = validStoredHash && hashHex

        ? Buffer.from(hashHex, "hex")

        : DUMMY_HASH;


    const actualKey = await deriveKey(
        password,
        salt
    );


    const matches = timingSafeEqual(
        actualKey,
        expectedKey
    );


    return validStoredHash && matches;

}