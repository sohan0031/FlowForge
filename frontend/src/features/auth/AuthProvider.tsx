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


    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const snapshot = useSyncExternalStore(

        store.subscribe,

        store.getSnapshot,

        store.getSnapshot

    );


    useEffect(() => {

        let mounted = true;
        const warn = () => setFailed(true);
        window.addEventListener("flowforge-logout-failed", warn);
        void Promise.resolve().then(async () => {
            if (mounted) await store.restore();
            if (mounted) setReady(true);
        });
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

            mounted = false;
            window.removeEventListener("flowforge-logout-failed", warn);
            store.dispose();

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

            {failed && <p role="alert">Server logout unconfirmed. Reconnect and sign out again before leaving this device.</p>}
            {ready ? children : <p role="status">Checking session…</p>}

        </AuthContext.Provider>

    );

}