import { Outlet } from "react-router";

import { Workflow } from "lucide-react";


export default function AuthLayout() {

    return (

        <main className="auth-layout">

            <div className="auth-container">

                <div className="auth-brand">

                    <span className="workspace-brand-icon">

                        <Workflow
                            size={24}
                            aria-hidden="true"
                        />

                    </span>

                    <span className="workspace-brand-name">
                        FlowForge
                    </span>

                </div>


                <div className="auth-card">

                    <Outlet />

                </div>

            </div>

        </main>

    );

}