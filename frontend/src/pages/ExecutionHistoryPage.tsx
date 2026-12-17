import { useSearchParams } from "react-router";

import { History } from "lucide-react";

import { z } from "zod";

import { useAuth } from "../features/auth/auth.context.ts";

import ExecutionWorkflowSelector from
    "../features/executions/ExecutionWorkflowSelector";

import ExecutionHistoryList from
    "../features/executions/ExecutionHistoryList";


function ExecutionHistoryContent() {

    const [searchParams, setSearchParams] =
        useSearchParams();


    const rawWorkflowId =
        searchParams.get("workflowId");

    const parsedWorkflowId =
        z.uuid().safeParse(rawWorkflowId);

    const workflowId = parsedWorkflowId.success

        ? parsedWorkflowId.data

        : null;


    function handleSelect(
        selectedWorkflowId: string | null
    ): void {

        const params = new URLSearchParams(
            searchParams
        );

        if (selectedWorkflowId) {

            params.set(
                "workflowId",
                selectedWorkflowId
            );

        } else {

            params.delete("workflowId");

        }

        setSearchParams(params);

    }


    return (

        <>

            <header className="workspace-page-header">

                <div>

                    <h1>Executions</h1>

                    <p>
                        Monitor workflow runs and review execution results.
                    </p>

                </div>

            </header>


            <div className="execution-page-content">

                <ExecutionWorkflowSelector
                    selectedWorkflowId={workflowId}
                    onSelect={handleSelect}
                />


                {rawWorkflowId && !workflowId && (

                    <div
                        className="auth-alert"
                        role="alert"
                    >

                        Invalid workflow identifier.
                        Please select a workflow.

                    </div>

                )}


                {workflowId ? (

                    <ExecutionHistoryList
                        key={workflowId}
                        workflowId={workflowId}
                    />

                ) : (

                    <section className="execution-history-panel">

                        <div className="execution-history-empty">

                            <History
                                size={36}
                                aria-hidden="true"
                            />

                            <h3>
                                Select a workflow
                            </h3>

                            <p>
                                Choose a workflow above to view
                                its execution history.
                            </p>

                        </div>

                    </section>

                )}

            </div>

        </>

    );

}


export default function ExecutionHistoryPage() {

    const { user } = useAuth();

    if (!user) {

        return null;

    }

    return (

        <ExecutionHistoryContent
            key={user.id}
        />

    );

}