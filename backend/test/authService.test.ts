import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { AppError } from "../src/common/errors/AppError.js";

import type {
    UserPersistence,
    PasswordOperations
} from "../src/modules/auth/auth.service.js";

import type {
    PublicUser,
    AuthenticationUser
} from "../src/modules/users/user.repository.js";


// TEST ENVIRONMENT

if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL =
        "postgresql://test:test@127.0.0.1:5432/flowforge_test";
}

const { AuthService } = await import(
    "../src/modules/auth/auth.service.js"
);

const { DuplicateEmailError } = await import(
    "../src/modules/users/user.repository.js"
);


// TEST CONSTANTS

const USER_ID = "550e8400-e29b-41d4-a716-446655440001";
const EMAIL = "test@flowforge.example";
const PASSWORD = "FlowForge-Test-Password@123";
const HASH = "TEST_PASSWORD_HASH";
const TIME = new Date("2026-01-01T10:00:00.000Z");

const publicUser: PublicUser = {
    id: USER_ID,
    name: "FlowForge User",
    email: EMAIL,
    createdAt: TIME,
    updatedAt: TIME
};

const authenticationUser: AuthenticationUser = {
    ...publicUser,
    passwordHash: HASH
};

const registerInput = {
    name: "FlowForge User",
    email: EMAIL,
    password: PASSWORD
};

const loginInput = {
    email: EMAIL,
    password: PASSWORD
};


// REPOSITORY TEST DOUBLE

function createRepository(
    overrides: Partial<UserPersistence> = {}
) {
    const defaults: UserPersistence = {
        async create() {
            return publicUser;
        },
        async findByEmailForAuthentication() {
            return authenticationUser;
        },
        async findById() {
            return publicUser;
        }
    };

    return {
        create: mock.fn(
            overrides.create ?? defaults.create
        ),
        findByEmailForAuthentication: mock.fn(
            overrides.findByEmailForAuthentication ??
            defaults.findByEmailForAuthentication
        ),
        findById: mock.fn(
            overrides.findById ?? defaults.findById
        )
    };
}


// PASSWORD SERVICE TEST DOUBLE

function createPasswords(
    overrides: Partial<PasswordOperations> = {}
) {
    const defaults: PasswordOperations = {
        async hashPassword() {
            return HASH;
        },
        async verifyPassword(password, storedHash) {
            return password === PASSWORD &&
                storedHash === HASH;
        }
    };

    return {
        hashPassword: mock.fn(
            overrides.hashPassword ??
            defaults.hashPassword
        ),
        verifyPassword: mock.fn(
            overrides.verifyPassword ??
            defaults.verifyPassword
        )
    };
}


// ERROR ASSERTION HELPER

function matchesError(
    statusCode: number,
    code: string
) {
    return (error: unknown): boolean =>
        error instanceof AppError &&
        error.statusCode === statusCode &&
        error.code === code;
}


// TEST 1: SUCCESSFUL REGISTRATION

test("Registers users with normalized fields and hashed passwords", async () => {

    const repository = createRepository();
    const passwords = createPasswords();

    const service = new AuthService(
        repository, passwords
    );

    const result = await service.register({
        name: "  FlowForge User  ",
        email: `  ${EMAIL.toUpperCase()}  `,
        password: PASSWORD
    });

    assert.deepEqual(result, publicUser);

    assert.deepEqual(
        passwords.hashPassword.mock.calls[0]?.arguments,
        [PASSWORD]
    );

    assert.deepEqual(
        repository.create.mock.calls[0]?.arguments,
        [{
            name: "FlowForge User",
            email: EMAIL,
            passwordHash: HASH
        }]
    );

    assert.equal("passwordHash" in result, false);
    assert.equal("password" in result, false);
});


// TEST 2: INVALID REGISTRATION REQUESTS

test("Rejects invalid registration requests before hashing", async () => {

    const repository = createRepository();
    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    const invalidInputs = [
        { ...registerInput, name: "" },
        { ...registerInput, name: "   " },
        { ...registerInput, name: "x".repeat(101) },
        { ...registerInput, name: "User\u0000Name" },
        { ...registerInput, email: "invalid-email" },
        { ...registerInput, email: "a".repeat(255) },
        { ...registerInput, password: "short" },
        { ...registerInput, password: "a".repeat(14) },
        { ...registerInput, password: "a".repeat(1025) },
        { ...registerInput, password: "é".repeat(513) },
        { ...registerInput, password: PASSWORD + "\uD800" },
        { ...registerInput, role: "ADMIN" },
        { ...registerInput, passwordHash: HASH },
        { email: EMAIL, password: PASSWORD },
        { name: "User", email: EMAIL },
        null
    ];

    for (const input of invalidInputs) {
        await assert.rejects(
            service.register(input),
            matchesError(400, "VALIDATION_ERROR")
        );
    }

    assert.equal(
        passwords.hashPassword.mock.callCount(), 0
    );

    assert.equal(
        repository.create.mock.callCount(), 0
    );
});


// TEST 3: PASSWORD INPUT PRESERVATION

test("Preserves password whitespace and Unicode characters", async () => {

    const repository = createRepository();
    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    const password = "  FlowForge-Password-é-🔐  ";

    await service.register({
        ...registerInput,
        password
    });

    assert.deepEqual(
        passwords.hashPassword.mock.calls[0]?.arguments,
        [password]
    );

    const minimumPassword = "aB3!cD4?eF5#gH6";

    await service.register({
        ...registerInput,
        password: minimumPassword
    });

    assert.deepEqual(
        passwords.hashPassword.mock.calls[1]?.arguments,
        [minimumPassword]
    );

    const maximumPassword = "éñ".repeat(256);

    await service.register({
        ...registerInput,
        password: maximumPassword
    });

    assert.deepEqual(
        passwords.hashPassword.mock.calls[2]?.arguments,
        [maximumPassword]
    );
});


// TEST 4: DUPLICATE EMAIL

test("Converts duplicate email errors into HTTP 409 errors", async () => {

    const repository = createRepository({
        async create() {
            throw new DuplicateEmailError();
        }
    });

    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    await assert.rejects(
        service.register(registerInput),
        matchesError(409, "EMAIL_ALREADY_REGISTERED")
    );

    assert.equal(
        passwords.hashPassword.mock.callCount(), 1
    );

    assert.equal(
        repository.create.mock.callCount(), 1
    );
});


// TEST 5: UNEXPECTED PERSISTENCE ERRORS

test("Propagates unexpected persistence errors", async () => {

    const failure = new Error("Database unavailable");

    const repository = createRepository({
        async create() {
            throw failure;
        }
    });

    const service = new AuthService(
        repository, createPasswords()
    );

    await assert.rejects(
        service.register(registerInput),
        (error: unknown) => error === failure
    );
});


// TEST 6: SUCCESSFUL LOGIN

test("Verifies login credentials without exposing password hashes", async () => {

    const repository = createRepository();
    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    const result = await service.login({
        email: `  ${EMAIL.toUpperCase()}  `,
        password: PASSWORD
    });

    assert.deepEqual(result, publicUser);

    assert.deepEqual(
        repository.findByEmailForAuthentication
            .mock.calls[0]?.arguments,
        [EMAIL]
    );

    assert.deepEqual(
        passwords.verifyPassword.mock.calls[0]?.arguments,
        [PASSWORD, HASH]
    );

    assert.equal("passwordHash" in result, false);
    assert.equal("password" in result, false);
});


// TEST 7: INVALID CREDENTIALS

test("Returns consistent errors for wrong passwords and missing accounts", async () => {

    const expectedError = matchesError(
        401, "INVALID_CREDENTIALS"
    );

    const repository = createRepository();
    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    await assert.rejects(
        service.login({
            email: EMAIL,
            password: "Incorrect password"
        }),
        expectedError
    );

    const missingRepository = createRepository({
        async findByEmailForAuthentication() {
            return null;
        }
    });

    const missingPasswords = createPasswords();

    const missingService = new AuthService(
        missingRepository, missingPasswords
    );

    await assert.rejects(
        missingService.login(loginInput),
        expectedError
    );

    // Missing accounts must still invoke password verification.

    assert.deepEqual(
        missingPasswords.verifyPassword
            .mock.calls[0]?.arguments,
        [PASSWORD, null]
    );

    const disabledRepository = createRepository({
        async findByEmailForAuthentication() {
            return {
                ...authenticationUser,
                passwordHash: "DISABLED_SEED_ACCOUNT"
            };
        }
    });

    const disabledService = new AuthService(
        disabledRepository, createPasswords()
    );

    await assert.rejects(
        disabledService.login(loginInput),
        expectedError
    );
});


// TEST 8: INVALID LOGIN INPUT

test("Rejects malformed login requests before authentication", async () => {

    const repository = createRepository();
    const passwords = createPasswords();
    const service = new AuthService(repository, passwords);

    const invalidInputs = [
        { ...loginInput, email: "invalid-email" },
        { ...loginInput, password: "" },
        { ...loginInput, password: "a".repeat(1025) },
        { ...loginInput, password: "é".repeat(513) },
        { ...loginInput, password: PASSWORD + "\uD800" },
        { ...loginInput, ownerId: USER_ID },
        { ...loginInput, role: "ADMIN" },
        { email: EMAIL },
        null
    ];

    for (const input of invalidInputs) {
        await assert.rejects(
            service.login(input),
            matchesError(400, "VALIDATION_ERROR")
        );
    }

    assert.equal(
        repository.findByEmailForAuthentication
            .mock.callCount(), 0
    );

    assert.equal(
        passwords.verifyPassword.mock.callCount(), 0
    );
});


// TEST 9: AUTHENTICATED USER PROFILE

test("Returns public user profiles without private authentication fields", async () => {

    const repository = createRepository({
        async findById() {
            return authenticationUser;
        }
    });

    const service = new AuthService(
        repository, createPasswords()
    );

    const result = await service.getCurrentUser(USER_ID);

    assert.deepEqual(result, publicUser);

    assert.equal("passwordHash" in result, false);

    assert.deepEqual(
        repository.findById.mock.calls[0]?.arguments,
        [USER_ID]
    );
});


// TEST 10: INVALID OR MISSING USER PROFILE

test("Rejects malformed user IDs and nonexistent profiles", async () => {

    const repository = createRepository({
        async findById() {
            return null;
        }
    });

    const service = new AuthService(
        repository, createPasswords()
    );

    const expected = matchesError(
        401, "UNAUTHORIZED"
    );

    await assert.rejects(
        service.getCurrentUser("invalid-id"),
        expected
    );

    assert.equal(
        repository.findById.mock.callCount(), 0
    );

    await assert.rejects(
        service.getCurrentUser(USER_ID),
        expected
    );

    assert.equal(
        repository.findById.mock.callCount(), 1
    );
});


// TEST 11: AUTHENTICATION RESOURCE LIMITS

test("Propagates authentication resource exhaustion errors", async () => {

    const repository = createRepository();

    const failure = new AppError(
        503,
        "AUTHENTICATION_BUSY",
        "Authentication service is busy"
    );

    const passwords = createPasswords({
        async hashPassword() {
            throw failure;
        },
        async verifyPassword() {
            throw failure;
        }
    });

    const service = new AuthService(
        repository, passwords
    );

    const expected = matchesError(
        503, "AUTHENTICATION_BUSY"
    );

    await assert.rejects(
        service.register(registerInput),
        expected
    );

    assert.equal(
        repository.create.mock.callCount(), 0
    );

    await assert.rejects(
        service.login(loginInput),
        expected
    );
});

// TEST 12: PASSWORD SCREENING BEFORE HASHING

test("Rejects weak registration passwords before hashing or persistence", async () => {

    const repository = createRepository();
    const passwords = createPasswords();

    const service = new AuthService(
        repository,
        passwords
    );

    const weakPasswords = [
        "flowforgepassword123",
        "passwordpassword",
        "a".repeat(20),
        "123456789012345"
    ];

    for (const password of weakPasswords) {

        await assert.rejects(

            service.register({
                ...registerInput,
                password
            }),

            matchesError(400, "WEAK_PASSWORD")

        );

    }

    assert.equal(
        passwords.hashPassword.mock.callCount(),
        0
    );

    assert.equal(
        repository.create.mock.callCount(),
        0
    );

});

