export interface PublicUser {
    id: string;
    name: string;
    email: string;
    createdAt: string;
    updatedAt: string;
}

export interface RegisterCredentials {
    name: string;
    email: string;
    password: string;
}

export interface LoginCredentials {
    email: string;
    password: string;
}

export interface LoginResponse {
    accessToken: string;
    tokenType: "Bearer";
    expiresIn: number;
    user: PublicUser;
}

export interface AuthSession {
    accessToken: string;
    expiresAt: number;
    user: PublicUser;
}