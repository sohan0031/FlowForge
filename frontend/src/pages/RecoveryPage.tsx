import { useEffect, useRef, useState } from "react";
import PasswordField from "../features/auth/PasswordField";
import { Link } from "react-router";
import { apiClient, isRecord, invalidApiResponse } from "../services/api.ts";

export default function RecoveryPage() {
    const [step, setStep] = useState<"email" | "code" | "done">("email");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    async function submit(form: HTMLFormElement) {
        if (active.current) return;
        const fields = new FormData(form);
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        setError("");
        try {
            if (step === "email") {
                await apiClient.requestData("/api/auth/forgot-password", data => {
                    if (!isRecord(data) || data.accepted !== true) throw invalidApiResponse();
                }, { method: "POST", body: { email: fields.get("email") }, signal: controller.signal });
            } else {
                await apiClient.requestNoContent("/api/auth/reset-password", { method: "POST",
                    body: { token: fields.get("code"), password: fields.get("password") }, signal: controller.signal });
            }
            if (!controller.signal.aborted) {
                setPassword("");
                setStep(step === "email" ? "code" : "done");
            }
        } catch {
            if (!controller.signal.aborted) setError(step === "email" ? "Check your address and try again later."
                : "Check the code and password. Request a new code if the old one has expired.");
        } finally {
            active.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }
    return <div className="auth-page">
        <h1>Reset password</h1>
        {error && <p role="alert" className="auth-alert">{error}</p>}
        {step === "done" ? <p role="status">Password changed. Sign in again.</p> :
            <form key={step} className="auth-form" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget); }}>
                {step === "email" ? <label className="auth-field">Email address
                    <input required name="email" type="email" autoComplete="email" maxLength={254} />
                </label> : <>
                    <p role="status">If the account exists, check your email for a code valid for 15 minutes.</p>
                    <label className="auth-field">Reset code
                        <input required name="code" autoComplete="one-time-code" maxLength={43} />
                    </label>
                    <PasswordField id="reset-password" value={password} label="New password"
                        minLength={15} autoComplete="new-password" onChange={setPassword} disabled={busy}
                        hint="Use at least 15 characters. Avoid common passwords and personal details." />
                </>}
                <button className="auth-submit-button" disabled={busy}>{step === "email" ? "Send reset code" : "Change password"}</button>
                {step === "code" && <button type="button" disabled={busy} onClick={() => { setPassword(""); setError(""); setStep("email"); }}>Request another code</button>}
            </form>}
        <Link className="auth-text-link" to="/login">Return to sign in</Link>
    </div>;
}
