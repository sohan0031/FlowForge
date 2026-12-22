import type {

    WorkflowMetadata,

    WorkflowField,

    WorkflowFieldErrors

} from "./workflow.forms.ts";


interface WorkflowMetadataFieldsProps {

    idPrefix: string;

    values: WorkflowMetadata;

    errors: WorkflowFieldErrors;

    disabled?: boolean;

    onChange: (
        field: WorkflowField,
        value: string
    ) => void;

}


export default function WorkflowMetadataFields({

    idPrefix,

    values,

    errors,

    disabled,

    onChange

}: WorkflowMetadataFieldsProps) {

    const nameId = `${idPrefix}-name`;

    const descriptionId =
        `${idPrefix}-description`;


    return (

        <>

            <div className="auth-field workflow-field">

                <label htmlFor={nameId}>
                    Workflow name
                </label>

                <input
                    id={nameId}
                    name="name"
                    type="text"
                    value={values.name}
                    placeholder="e.g. Product Price Monitor"
                    required
                    disabled={disabled}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={
                        errors.name
                            ? `${nameId}-error`
                            : undefined
                    }
                    onChange={event =>

                        onChange(
                            "name",
                            event.target.value
                        )

                    }
                />

                <small>{values.name.length} / 150 characters</small>
                {errors.name && (

                    <p
                        id={`${nameId}-error`}
                        className="auth-field-error"
                    >
                        {errors.name}
                    </p>

                )}

            </div>


            <div className="auth-field workflow-field">

                <label htmlFor={descriptionId}>

                    Description

                    <span className="workflow-optional">
                        {" "}(optional)
                    </span>

                </label>

                <textarea
                    id={descriptionId}
                    name="description"
                    value={values.description}
                    rows={5}
                    placeholder="Describe what this workflow does..."
                    disabled={disabled}
                    aria-invalid={
                        Boolean(errors.description)
                    }
                    aria-describedby={
                        errors.description
                            ? `${descriptionId}-error`
                            : undefined
                    }
                    onChange={event =>

                        onChange(
                            "description",
                            event.target.value
                        )

                    }
                />

                <small>{values.description.length} / 2000 characters</small>
                {errors.description && (

                    <p
                        id={`${descriptionId}-error`}
                        className="auth-field-error"
                    >
                        {errors.description}
                    </p>

                )}

            </div>

        </>

    );

}