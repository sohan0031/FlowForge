import {
    describe,
    expect,
    test
} from "vitest";

import {

    render,

    screen

} from "@testing-library/react";

import ExecutionJsonViewer from
    "../src/features/executions/ExecutionJsonViewer";


describe("ExecutionJsonViewer", () => {

    test("Displays serialized JSON values", () => {

        const value = {

            productId: 1,

            title: "Demo Product",

            available: true

        };


        const { container } = render(

            <ExecutionJsonViewer

                title="Node output"

                value={value}

            />

        );


        expect(

            screen.getByText("Node output")

        ).toBeTruthy();


        expect(

            container.querySelector("pre")?.textContent?.trim()

        ).toBe(

            JSON.stringify(value, null, 2)

        );

    });


    test("Handles null execution results", () => {

        const { container } = render(

            <ExecutionJsonViewer

                title="Error details"

                value={null}

            />

        );


        expect(

            container.querySelector("pre")?.textContent?.trim()

        ).toBe("null");

    });


    test("Displays JSON as text without interpreting HTML", () => {

        const value = {

            content: "<img src=x onerror=alert(1)>"

        };


        const { container } = render(

            <ExecutionJsonViewer

                title="Untrusted output"

                value={value}

            />

        );


        expect(

            container.querySelector("img")

        ).toBeNull();


        expect(

            container.querySelector("pre")?.textContent

        ).toContain(

            "<img src=x onerror=alert(1)>"

        );

    });


    test("Limits excessively large JSON previews", () => {

        const { container } = render(

            <ExecutionJsonViewer

                title="Large output"

                value={{
                    data: "a".repeat(40000)
                }}

            />

        );


        const preview =
            container.querySelector("pre")?.textContent?.trim();


        expect(preview?.length).toBe(30000);


        expect(

            screen.getByText(
                "Preview limited to the first 30,000 characters."
            )

        ).toBeTruthy();

    });


    test("Keeps result details collapsed initially", () => {

        const { container } = render(

            <ExecutionJsonViewer

                title="Execution output"

                value={{ success: true }}

            />

        );


        const details =
            container.querySelector("details");


        expect(details).not.toBeNull();

        expect(details?.open).toBe(false);

    });

});