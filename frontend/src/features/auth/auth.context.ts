import {
    createContext,
    useContext
} from "react";

import type {
    AuthSnapshot,
    AuthStore
} from "./auth.store.ts";


export interface AuthContextValue
    extends AuthSnapshot,

    Pick<
        AuthStore,
        | "login"
        | "logout"
        | "requestData"
        | "requestNoContent"
    > {}


export const AuthContext =
    createContext<AuthContextValue | null>(null);


// Reusable authentication hook.

export function useAuth(): AuthContextValue {

    const context = useContext(AuthContext);

    if (!context) {

        throw new Error(
            "useAuth must be used inside AuthProvider."
        );

    }

    return context;

}