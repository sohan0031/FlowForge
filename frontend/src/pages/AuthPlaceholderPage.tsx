import {
    Link,
    useLocation
} from "react-router";


interface AuthPlaceholderPageProps {

    mode: "login" | "register";

}


export default function AuthPlaceholderPage({
    mode
}: AuthPlaceholderPageProps) {

    const location = useLocation();

    const isLogin = mode === "login";

    return (

        <div className="auth-placeholder">

            <h1>

                {isLogin
                    ? "Sign in"
                    : "Create an account"}

            </h1>

            <p>

                {isLogin

                    ? "The sign-in form will be connected in the next implementation section."

                    : "The registration form will be connected in the next implementation section."}

            </p>


            <Link
                className="auth-text-link"
                to={isLogin ? "/register" : "/login"}
                state={location.state}
            >

                {isLogin

                    ? "Create an account"

                    : "Return to sign in"}

            </Link>

        </div>

    );

}