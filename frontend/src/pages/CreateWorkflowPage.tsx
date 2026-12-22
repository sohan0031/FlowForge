import {

    useEffect,

    useRef,

    useState

} from "react";

import type { FormEvent } from "react";

import {

    Link,

    useNavigate

} from "react-router";

import {

    ArrowLeft,

    Plus,

    LoaderCircle,

    CircleAlert

} from "lucide-react";

import {

    useAuth

} from "../features/auth/auth.context.ts";

import {

    createWorkflowApi

} from "../features/workflows/workflow.api.ts";

import {

    validateWorkflowMetadata,

    normalizeWorkflowMetadata,

    getWorkflowFormFeedback

} from "../features/workflows/workflow.forms.ts";

import type {

    WorkflowMetadata,

    WorkflowField,

    WorkflowFieldErrors

} from "../features/workflows/workflow.forms.ts";

import WorkflowMetadataFields from
    "../features/workflows/WorkflowMetadataFields";


export default function CreateWorkflowPage() {

    const navigate = useNavigate();

    const {
        requestData,
        requestNoContent
    } = useAuth();


    const [values, setValues] =
        useState<WorkflowMetadata>({
            name: "",
            description: ""
        });


    const [errors, setErrors] =
        useState<WorkflowFieldErrors>({});


    const [message, setMessage] =
        useState<string | null>(null);


    const [isSubmitting, setIsSubmitting] =
        useState(false);


    const controllerRef =
        useRef<AbortController | null>(null);


    useEffect(() => {

        return () => {

            controllerRef.current?.abort();

            controllerRef.current = null;

        };

    }, []);


    function handleChange(

        field: WorkflowField,

        value: string

    ): void {

        setValues(previous => ({

            ...previous,

            [field]: value

        }));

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

        if (controllerRef.current) {

            return;

        }


        const validationErrors =
            validateWorkflowMetadata(values);

        setErrors(validationErrors);

        setMessage(null);


        if (
            Object.keys(validationErrors).length > 0
        ) {

            setMessage(
                "Please check the highlighted fields."
            );

            return;

        }


        const controller = new AbortController();

        controllerRef.current = controller;

        setIsSubmitting(true);


        try {

            const api = createWorkflowApi({

                requestData,

                requestNoContent

            });


            await api.create(

                {

                    ...normalizeWorkflowMetadata(values),

                    definition: {

                        nodes: [],

                        edges: []

                    }

                },

                controller.signal

            );


            controller.signal.throwIfAborted();


            navigate(

                "/workflows",

                { replace: true }

            );

        } catch (error) {

            if (!controller.signal.aborted) {

                const feedback =
                    getWorkflowFormFeedback(error);

                setErrors(feedback.fields);

                setMessage(feedback.message);

            }

        } finally {

            if (
                controllerRef.current === controller
            ) {

                controllerRef.current = null;

                setIsSubmitting(false);

            }

        }

    }


    return (

        <div className="workspace-page flows flows-create">

            <Link

                to="/workflows"

                className="workflow-back-link"

            >

                <ArrowLeft
                    size={17}
                    aria-hidden="true"
                />

                Back to workflows

            </Link>


            <header className="workspace-page-header">

                <div>

                    <h1>Create workflow</h1>

                    <p>
                        New workflows start as drafts.
                    </p>

                </div>

            </header>


            <section className="workflow-form-card">

                <form

                    className="workflow-form"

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


                    <WorkflowMetadataFields

                        idPrefix="create-workflow"

                        values={values}

                        errors={errors}

                        disabled={isSubmitting}

                        onChange={handleChange}

                    />


                    <div className="workflow-form-actions">

                        <button

                            type="button"

                            className="workflow-secondary-button"

                            disabled={isSubmitting}

                            onClick={() =>
                                navigate("/workflows")
                            }

                        >

                            Cancel

                        </button>


                        <button

                            type="submit"

                            className="workflow-primary-button"

                            disabled={isSubmitting}

                        >

                            {isSubmitting ? (

                                <>

                                    <LoaderCircle
                                        size={18}
                                        className="loading-spinner"
                                        aria-hidden="true"
                                    />

                                    Creating...

                                </>

                            ) : (

                                <>

                                    <Plus
                                        size={18}
                                        aria-hidden="true"
                                    />

                                    Create workflow

                                </>

                            )}

                        </button>

                    </div>

                </form>

            </section>

        </div>

    );

}