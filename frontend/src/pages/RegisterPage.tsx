import {
    useEffect,
    useRef,
    useState
} from "react";

import type { FormEvent } from "react";

import {
    Link,
    useLocation,
    useNavigate
} from "react-router";

import {
    ArrowRight,
    LoaderCircle,
    CircleAlert
} from "lucide-react";

import {
    authApi
} from "../features/auth/auth.api.ts";

import {
    validateRegistration,
    getAuthFormFeedback
} from "../features/auth/auth.forms.ts";

import type {
    AuthField,
    AuthFieldErrors
} from "../features/auth/auth.forms.ts";

import {
    getPostLoginPath
} from "../features/auth/auth.redirect.ts";

import PasswordField from
    "../features/auth/PasswordField";


export default function RegisterPage() {

    const navigate = useNavigate();

    const location = useLocation();

    const [name, setName] = useState("");

    const [email, setEmail] = useState("");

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

            name: name.trim(),

            email: email.trim(),

            password

        };


        const validationErrors =
            validateRegistration(credentials);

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

            const user = await authApi.register(

                credentials,

                attempt.signal

            );

            attempt.signal.throwIfAborted();


            navigate(

                "/login",

                {
                    replace: true,

                    state: {

                        from: getPostLoginPath(
                            location.state
                        ),

                        registrationSuccess: true,

                        registeredEmail: user.email

                    }
                }

            );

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

                <h1>Create your account</h1>

                <p>
                    Get started with your FlowForge workspace.
                </p>

            </header>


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

                    <label htmlFor="register-name">
                        Full name
                    </label>

                    <input
                        id="register-name"
                        name="name"
                        type="text"
                        value={name}
                        autoComplete="name"
                        placeholder="Your name"
                        disabled={isSubmitting}
                        aria-invalid={
                            Boolean(errors.name)
                        }
                        aria-describedby={
                            errors.name
                                ? "register-name-error"
                                : undefined
                        }
                        required
                        onChange={event => {

                            setName(event.target.value);

                            clearError("name");

                        }}
                    />

                    {errors.name && (

                        <p
                            id="register-name-error"
                            className="auth-field-error"
                        >
                            {errors.name}
                        </p>

                    )}

                </div>


                <div className="auth-field">

                    <label htmlFor="register-email">
                        Email address
                    </label>

                    <input
                        id="register-email"
                        name="email"
                        type="email"
                        value={email}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@example.com"
                        disabled={isSubmitting}
                        aria-invalid={
                            Boolean(errors.email)
                        }
                        aria-describedby={
                            errors.email
                                ? "register-email-error"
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
                            id="register-email-error"
                            className="auth-field-error"
                        >
                            {errors.email}
                        </p>

                    )}

                </div>


                <PasswordField
                    id="register-password"
                    value={password}
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    error={errors.password}
                    hint="Use at least 15 characters and avoid common passwords."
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

                            Creating account...

                        </>

                    ) : (

                        <>

                            Create account

                            <ArrowRight
                                size={19}
                                aria-hidden="true"
                            />

                        </>

                    )}

                </button>

            </form>


            <footer className="auth-footer">

                <span>Already have an account?</span>

                <Link
                    to="/login"
                    state={location.state}
                    className="auth-text-link"
                >
                    Sign in
                </Link>

            </footer>

        </div>

    );

}