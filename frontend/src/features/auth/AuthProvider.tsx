import {

    useEffect,

    useMemo,

    useState,

    useSyncExternalStore

} from "react";


import type { ReactNode } from "react";

import { AuthContext } from "./auth.context.ts";

import { createAuthStore } from "./auth.store.ts";


interface AuthProviderProps {

    children: ReactNode;

}


export default function AuthProvider({
    children
}: AuthProviderProps) {

    const [store] = useState(
        () => createAuthStore()
    );


    const snapshot = useSyncExternalStore(

        store.subscribe,

        store.getSnapshot,

        store.getSnapshot

    );


    useEffect(() => {

        const handleVisibilityChange = () => {

            if (document.visibilityState === "visible") {

                store.checkExpiry();

            }

        };

        const handleFocus = () => {

            store.checkExpiry();

        };


        document.addEventListener(

            "visibilitychange",

            handleVisibilityChange

        );

        window.addEventListener(

            "focus",

            handleFocus

        );


        return () => {

            document.removeEventListener(

                "visibilitychange",

                handleVisibilityChange

            );

            window.removeEventListener(

                "focus",

                handleFocus

            );

            store.logout();

        };

    }, [store]);


    const value = useMemo(

        () => ({

            ...snapshot,

            login: store.login,

            logout: store.logout,

            requestData: store.requestData,

            requestNoContent: store.requestNoContent

        }),

        [snapshot, store]

    );


    return (

        <AuthContext.Provider value={value}>

            {children}

        </AuthContext.Provider>

    );

}