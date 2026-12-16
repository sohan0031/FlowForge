import {
    Navigate,
    Outlet,
    useLocation
} from "react-router";

import { useAuth } from "./auth.context.ts";

import {
    getPostLoginPath
} from "./auth.redirect.ts";


// Restrict workspace pages to authenticated users.

export function RequireAuth() {

    const { isAuthenticated } = useAuth();

    const location = useLocation();

    if (!isAuthenticated) {

        return (

            <Navigate
                to="/login"
                replace
                state={{
                    from:
                        location.pathname +
                        location.search +
                        location.hash
                }}
            />

        );

    }

    return <Outlet />;

}


// Prevent authenticated users from returning
// to the login and registration pages.

export function PublicOnlyRoute() {

    const { isAuthenticated } = useAuth();

    const location = useLocation();

    if (isAuthenticated) {

        return (

            <Navigate
                to={getPostLoginPath(location.state)}
                replace
            />

        );

    }

    return <Outlet />;

}