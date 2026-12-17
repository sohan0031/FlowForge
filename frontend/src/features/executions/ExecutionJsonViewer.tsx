interface ExecutionJsonViewerProps {

    title: string;

    value: unknown;

}


const MAX_PREVIEW_LENGTH = 30000;


export default function ExecutionJsonViewer({

    title,

    value

}: ExecutionJsonViewerProps) {

    const json =
        JSON.stringify(value, null, 2) ?? "null";

    const isTruncated =
        json.length > MAX_PREVIEW_LENGTH;


    return (

        <details className="execution-json-viewer">

            <summary>{title}</summary>

            <pre tabIndex={0}>

                {json.slice(0, MAX_PREVIEW_LENGTH)}

            </pre>

            {isTruncated && (

                <p className="execution-json-notice">

                    Preview limited to the first 30,000 characters.

                </p>

            )}

        </details>

    );

}