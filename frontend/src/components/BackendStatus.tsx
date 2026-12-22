
import { useEffect, useState } from "react";

import { RefreshCw } from "lucide-react";
import { getBackendHealth } from "../services/api";

type Status = "loading" | "online" | "offline";

interface BackendState {
    status: Status;
    message: string;
}

export default function BackendStatus() {

    const [backend, setBackend] = useState<BackendState>({
        status: "loading",
        message: "Connecting to FlowForge backend..."
    });

    const [attempt, setAttempt] = useState(0);

    useEffect(() => {

        const controller = new AbortController();

        async function checkHealth() {

            try {

                const data = await getBackendHealth(
                    controller.signal
                );

                if (!controller.signal.aborted) {

                    setBackend({
                        status: "online",
                        message: data.message
                    });
                }

            } catch {

                if (!controller.signal.aborted) {

                    setBackend({
                        status: "offline",
                        message: "Unable to connect to FlowForge backend."
                    });
                }
            }
        }

        void checkHealth();

        return () => {
            controller.abort();
        };

    }, [attempt]);

    function handleRetry() {

        setBackend({
            status: "loading",
            message: "Checking backend connection..."
        });

        setAttempt(previous => previous + 1);
    }

    const labels = {
        loading: "Checking backend...",
        online: "Backend connected",
        offline: "Backend unavailable"
    };

    return (
        <section className="connectivity" title={backend.message}>

            <div
                className={`status-heading ${backend.status}`}
                role="status"
            >
                <span
                    className={`status-dot ${backend.status}`}
                ></span>

                <strong>
                    {labels[backend.status]}
                </strong>
            </div>


            <button
                className="icon-action"
                aria-label="Check backend connection"
                onClick={handleRetry}
                disabled={backend.status === "loading"}
            >
                <RefreshCw size={17} />
            </button>

        </section>
    );
}
