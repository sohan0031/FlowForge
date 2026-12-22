import {
    useEffect,
    useRef,
    useState
} from "react";

import type { FormEvent } from "react";

import {
    Link,
    useLocation
} from "react-router";

import {
    ArrowRight,
    LoaderCircle,
    CircleAlert,
    CircleCheck
} from "lucide-react";

import {
    useAuth
} from "../features/auth/auth.context.ts";

import {
    validateLogin,
    getAuthFormFeedback
} from "../features/auth/auth.forms.ts";

import type {
    AuthField,
    AuthFieldErrors
} from "../features/auth/auth.forms.ts";

import PasswordField from
    "../features/auth/PasswordField";

import { isRecord } from "../services/api.ts";


export default function LoginPage() {

    const { login } = useAuth();

    const location = useLocation();

    const registrationSucceeded =

        isRecord(location.state) &&

        location.state.registrationSuccess === true;

    const registeredEmail =

        registrationSucceeded &&

        isRecord(location.state) &&

        typeof location.state.registeredEmail === "string" &&

        location.state.registeredEmail.length <= 254

            ? location.state.registeredEmail

            : "";

    const [email, setEmail] = useState(
        registeredEmail
    );

    const [password, setPassword] = useState("");

    const [errors, setErrors] =
        useState<AuthFieldErrors>({});

    const [message, setMessage] =
        useState<string | null>(null);

    const [isSubmitting, setIsSubmitting] =
        useState(false);

    const attemptRef =
        useRef<AbortController | null>(null);


    useEffect(() => {

        return () => {

            attemptRef.current?.abort();

            attemptRef.current = null;

        };

    }, []);


    function clearError(
        field: AuthField
    ): void {

        setErrors(previous => ({

            ...previous,

            [field]: undefined

        }));

        setMessage(null);

    }


    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ): Promise<void> {

        event.preventDefault();

        if (attemptRef.current) {

            return;

        }

        const credentials = {

            email: email.trim(),

            password

        };

        const validationErrors =
            validateLogin(credentials);

        setErrors(validationErrors);

        setMessage(null);

        if (Object.keys(validationErrors).length > 0) {

            setMessage(
                "Please check the highlighted fields."
            );

            return;

        }


        const attempt = new AbortController();

        attemptRef.current = attempt;

        setIsSubmitting(true);


        try {

            await login(
                credentials,
                attempt.signal
            );

            // PublicOnlyRoute handles navigation
            // after successful authentication.

        } catch (error) {

            if (!attempt.signal.aborted) {

                const feedback =
                    getAuthFormFeedback(error);

                setErrors(feedback.fields);

                setMessage(feedback.message);

            }

        } finally {

            if (attemptRef.current === attempt) {

                attemptRef.current = null;

                setIsSubmitting(false);

            }

        }

    }


    return (

        <div className="auth-page">

            <header className="auth-page-header">

                <h1>Welcome back</h1>

                <p>
                    Sign in to your FlowForge workspace.
                </p>

            </header>

            {registrationSucceeded && (

    <div
        className="auth-success"
        role="status"
    >

        <CircleCheck
            size={18}
            aria-hidden="true"
        />

        <span>
            Account created successfully.
            Sign in to continue.
        </span>

    </div>

)}

            <form
                className="auth-form"
                onSubmit={handleSubmit}
                noValidate
                aria-busy={isSubmitting}
            >

                {message && (

                    <div
                        className="auth-alert"
                        role="alert"
                    >

                        <CircleAlert
                            size={18}
                            aria-hidden="true"
                        />

                        <span>{message}</span>

                    </div>

                )}


                <div className="auth-field">

                    <label htmlFor="login-email">
                        Email address
                    </label>

                    <input
                        id="login-email"
                        name="email"
                        type="email"
                        value={email}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@example.com"
                        disabled={isSubmitting}
                        aria-invalid={Boolean(errors.email)}
                        aria-describedby={
                            errors.email
                                ? "login-email-error"
                                : undefined
                        }
                        required
                        onChange={event => {

                            setEmail(event.target.value);

                            clearError("email");

                        }}
                    />

                    {errors.email && (

                        <p
                            id="login-email-error"
                            className="auth-field-error"
                        >
                            {errors.email}
                        </p>

                    )}

                </div>


                <PasswordField
                    id="login-password"
                    action={<Link className="auth-text-link" to="/recover">Forgot password?</Link>}
                    value={password}
                    autoComplete="current-password"
                    disabled={isSubmitting}
                    error={errors.password}
                    onChange={value => {

                        setPassword(value);

                        clearError("password");

                    }}
                />


                <button
                    type="submit"
                    className="auth-submit-button"
                    disabled={isSubmitting}
                >

                    {isSubmitting ? (

                        <>

                            <LoaderCircle
                                size={19}
                                className="loading-spinner"
                                aria-hidden="true"
                            />

                            Signing in...

                        </>

                    ) : (

                        <>

                            Sign in

                            <ArrowRight
                                size={19}
                                aria-hidden="true"
                            />

                        </>

                    )}

                </button>

            </form>



            <footer className="auth-footer">

                <span>Don't have an account?</span>

                <Link
                    to="/register"
                    state={location.state}
                    className="auth-text-link"
                >
                    Create an account
                </Link>

            </footer>

        </div>

    );

}