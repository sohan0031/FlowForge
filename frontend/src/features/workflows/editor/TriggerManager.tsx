import { Zap } from "lucide-react";
import EditorDialog from "./EditorDialog";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useAuth } from "../../auth/auth.context.ts";
import { ApiError } from "../../../services/api.ts";

const settings = z.strictObject({
    version: z.number().int().nonnegative(),
    webhookEnabled: z.boolean(),
    schedule: z.strictObject({ expression: z.string(), zone: z.string(), nextAt: z.iso.datetime().nullable() }).nullable()
});
const issued = settings.extend({ secret: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) });

function valid(expression: string, zone: string) {
    if (!/^(?:[0-5]?\d|\*\/(?:5|10|15|20|30)) (?:\*|[01]?\d|2[0-3]) \* \* (?:\*|[0-6](?:-[0-6])?)$/.test(expression)) return false;
    const days = expression.split(" ")[4]!;
    if (days.includes("-") && days[0]! >= days[2]!) return false;
    if (zone !== "UTC" && !zone.includes("/")) return false;
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; }
    catch { return false; }
}

type Props = { id: string; ready: boolean };
export default function TriggerManager(props: Props) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDialogElement>(null);
    function close() {
        ref.current?.close();
        setOpen(false);
    }
    return <section className="ff-triggers">
        <div className="ff-actions"><button type="button" aria-expanded={open} aria-label="Automatic triggers" title="Automatic triggers" onClick={() => {
            if (open) close();
            else { ref.current?.showModal(); setOpen(true); }
        }}>
            <Zap size={20} /><span>Automatic triggers</span>
        </button></div>
        <dialog className="ff-dialog ff-settings" aria-label="Automatic triggers" ref={ref} onCancel={close}>
            <header><h2>Trigger settings</h2><button className="outline-action" onClick={close}>Close</button></header>
            {open && <Panel {...props} />}
        </dialog>
    </section>;
}

function Panel({ id, ready }: Props) {
    const { requestData } = useAuth();
    const [data, setData] = useState<z.infer<typeof settings>>();
    const [confirm, setConfirm] = useState<"rotate" | "revoke" | "remove" | null>(null);
    const [copy, setCopy] = useState("");
    const endpoint = window.location.origin + "/api/webhooks/" + id;
    const [secret, setSecret] = useState("");
    const [expression, setExpression] = useState("0 9 * * 1-5");
    const [zone, setZone] = useState("UTC");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [refresh, setRefresh] = useState(0);
    const active = useRef<AbortController | null>(null);
    const path = "/api/workflows/" + id + "/triggers";

    useEffect(() => {
        const controller = new AbortController();
        active.current = controller;
        requestData(path, value => settings.parse(value), { signal: controller.signal }).then(result => {
            if (controller.signal.aborted) return;
            setData(result);
            if (result.schedule) {
                setExpression(result.schedule.expression);
                setZone(result.schedule.zone);
            }
        }).catch(() => {
            if (!controller.signal.aborted) setError("Unable to load triggers. Refresh to try again.");
        }).finally(() => { if (active.current === controller) active.current = null; });
        return () => { controller.abort(); active.current?.abort(); };
    }, [path, requestData, refresh]);

    // Recheck a due occurrence without discarding unsaved edits or a one-time key.
    useEffect(() => {
        const due = data?.schedule?.nextAt;
        if (!due || busy) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const current = await requestData(path, value => settings.parse(value), { signal: controller.signal });
                if (controller.signal.aborted || active.current) return;
                if (current.version !== data.version) {
                    setSecret("");
                    setError("Settings changed elsewhere. Refresh before editing.");
                } else setData(current);
            } catch {
                if (!controller.signal.aborted) setError("Next run could not be checked. Refresh settings.");
            }
        }, Math.max(15000, Date.parse(due) - Date.now() + 12000));
        return () => { clearTimeout(timer); controller.abort(); };
    }, [data, busy, path, requestData]);

    async function change(action: string, enabled = false) {
        if (active.current || !data) return;
        const schedule = { expression: expression.trim(), zone: zone.trim(), enabled };
        if (action === "schedule" && !valid(schedule.expression, schedule.zone)) {
            setError("Check the schedule format and IANA time zone.");
            return;
        }
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        setSecret("");
        setError("");
        try {
            const issue = action === "enable" || action === "rotate";
            const result = await requestData(path, value => {
                return issue ? issued.parse(value) : { ...settings.parse(value), secret: "" };
            }, { method: "PUT", signal: controller.signal, body: { version: data.version, action,
                ...(action === "schedule" ? schedule : {}) } });
            if (controller.signal.aborted) return;
            const { secret: key, ...updated } = result;
            setData(updated);
            setSecret(key);
        } catch (cause) {
            if (!controller.signal.aborted) setError(cause instanceof ApiError && cause.status === 503
                ? "Ask the server operator to configure the webhook key."
                : "Change unconfirmed. Refresh settings and rotate the webhook key if needed.");
        } finally {
            if (!controller.signal.aborted) { active.current = null; setBusy(false); }
        }
    }

    return <div className="ff-result">
        {confirm && <EditorDialog title={confirm === "remove" ? "Remove this schedule?" :
            confirm === "rotate" ? "Rotate signing key? The previous key will stop working." : "Disable webhook and revoke its key?"}
            cancel={() => setConfirm(null)}>
            <button onClick={() => { setConfirm(null); void change(confirm); }}>Confirm</button>
        </EditorDialog>}
        <p>Automatic runs use the saved workflow and need a running worker.</p>
        {!ready && <p>Save a ready workflow to enable triggers.</p>}
        <div className="ff-actions">
            <button type="button" disabled={busy} onClick={() => {
                setSecret(""); setData(undefined); setError(""); setRefresh(n => n + 1);
            }}>Refresh settings</button>
            {!data && !error && <span role="status">Loading triggers…</span>}
        </div>
        {error && <p role="alert">{error}</p>}
        {data && <>
            <h3>Webhook · {data.webhookEnabled ? "Enabled" : "Disabled"}</h3>
            {data.webhookEnabled && <div>POST <code>{endpoint}</code>
                <button className="outline-action" onClick={async () => {
                    try { await navigator.clipboard.writeText(endpoint); setCopy("Endpoint copied"); }
                    catch { setCopy("Select and copy the endpoint manually."); }
                }}>Copy endpoint</button><span role="status">{copy}</span></div>}
            <div className="ff-actions">
                <button type="button" disabled={busy || !ready} onClick={() => data.webhookEnabled ? setConfirm("rotate") : void change("enable")}>
                    {data.webhookEnabled ? "Rotate signing key" : "Enable webhook"}
                </button>
                {data.webhookEnabled && <button type="button" disabled={busy} onClick={() => setConfirm("revoke")}>
                    Disable and revoke key
                </button>}
            </div>
            {secret && <div className="ff-actions">
                <p>Save this signing key now. It is shown only once. <code>{secret}</code></p>
                <button type="button" onClick={() => setSecret("")}>Hide key</button>
            </div>}
            <h3>Schedule · {data.schedule?.nextAt ? "Enabled" : "Disabled"}</h3>
            {data.schedule?.nextAt && <p>Next due · {new Date(data.schedule.nextAt).toLocaleString(undefined,
                { timeZone: data.schedule.zone })} ({data.schedule.zone}) · {data.schedule.nextAt}</p>}
            <p id="schedule-help">Minute hour * * weekday. Use 0–59 or */5, */10, */15, */20, */30.
                Weekdays use 0 (Sunday) to 6, ranges or *.</p>
            <div className="ff-actions">
                <label>Schedule expression<input value={expression} maxLength={40} aria-describedby="schedule-help"
                    onChange={e => setExpression(e.target.value)} /></label>
                <label>IANA time zone<input value={zone} maxLength={80} placeholder="Europe/Paris"
                    onChange={e => setZone(e.target.value)} /></label>
                <button type="button" disabled={busy || !ready} onClick={() => void change("schedule", true)}>Save and enable schedule</button>
                {data.schedule?.nextAt && <button type="button" disabled={busy} onClick={() => void change("pause")}>Disable schedule</button>}
                {data.schedule && <button type="button" disabled={busy} onClick={() => setConfirm("remove")}>Remove schedule</button>}
            </div>
        </>}
    </div>;
}
