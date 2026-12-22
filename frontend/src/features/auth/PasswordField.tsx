import { useState, type ReactNode } from "react";

import { Eye, EyeOff } from "lucide-react";


interface PasswordFieldProps {

    id: string;
    label?: string;
    minLength?: number;
    action?: ReactNode;

    value: string;

    onChange: (value: string) => void;

    autoComplete:
        "current-password" | "new-password";

    error?: string;

    hint?: string;

    disabled?: boolean;

}


export default function PasswordField({

    id,
    label = "Password",
    minLength,
    action,

    value,

    onChange,

    autoComplete,

    error,

    hint,

    disabled

}: PasswordFieldProps) {

    const [visible, setVisible] = useState(false);

    const description = [

        hint ? `${id}-hint` : "",

        error ? `${id}-error` : ""

    ].filter(Boolean).join(" ");


    return (

        <div className="auth-field">

            <div className="password-label"><label htmlFor={id}>{label}</label>{action}</div>

            <div className="password-input-container">

                <input
                    id={id}
                    name="password"
                    type={visible ? "text" : "password"}
                    value={value}
                    onChange={event =>
                        onChange(event.target.value)
                    }
                    autoComplete={autoComplete}
                    disabled={disabled}
                    required minLength={minLength}
                    spellCheck={false}
                    aria-invalid={Boolean(error)}
                    aria-describedby={
                        description || undefined
                    }
                    placeholder="Enter your password"
                />


                <button
                    className="password-toggle"
                    type="button"
                    disabled={disabled}
                    aria-label={
                        visible
                            ? "Hide password"
                            : "Show password"
                    }
                    aria-controls={id}
                    onClick={() =>
                        setVisible(previous => !previous)
                    }
                >

                    {visible

                        ? <EyeOff
                            size={19}
                            aria-hidden="true"
                        />

                        : <Eye
                            size={19}
                            aria-hidden="true"
                        />}

                </button>

            </div>


            {hint && (

                <p
                    id={`${id}-hint`}
                    className="auth-field-hint"
                >
                    {hint}
                </p>

            )}


            {error && (

                <p
                    id={`${id}-error`}
                    className="auth-field-error"
                >
                    {error}
                </p>

            )}

        </div>

    );

}