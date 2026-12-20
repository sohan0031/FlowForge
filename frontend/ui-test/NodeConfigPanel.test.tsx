import {
    describe,
    expect,
    test,
    vi
} from "vitest";

import {
    render,
    screen
} from "@testing-library/react";

import userEvent from "@testing-library/user-event";

import NodeConfigPanel from
    "../src/features/workflows/editor/NodeConfigPanel";

import { createDraftNode } from
    "../src/features/workflows/editor/editor.model.ts";


const origin = { x: 0, y: 0 };


describe("NodeConfigPanel", () => {

    test("Keeps manual mode read-only and applies trigger label edits", async () => {
        const user = userEvent.setup();
        const onApply = vi.fn();
        render(
            <NodeConfigPanel
                node={createDraftNode("trigger", origin, "start")}
                onApply={onApply}
            />
        );

        const mode = screen.getByRole<HTMLInputElement>("textbox", {
            name: "Trigger mode",
            description: "Starts when the user runs the workflow."
        });
        expect(mode.readOnly).toBe(true);
        expect(mode.value).toBe("Manual");

        const label = screen.getByLabelText("Node label");
        await user.clear(label);
        await user.type(label, "Start here");
        await user.click(screen.getByRole("button", { name: "Apply changes" }));
        expect(onApply).toHaveBeenCalledWith(
            "start", expect.objectContaining({ label: "Start here" })
        );
    });

    test("Lets users correct duplicate transform fields before applying", async () => {
        const user = userEvent.setup();
        const onApply = vi.fn();
        render(
            <NodeConfigPanel
                node={createDraftNode("transform", origin, "select")}
                onApply={onApply}
            />
        );

        const fields = screen.getByRole("textbox", {
            name: "Fields to extract",
            description: "Enter up to 50 unique top-level field names separated by commas."
        });
        const apply = screen.getByRole("button", { name: "Apply changes" });
        await user.type(fields, "id,id");
        await user.click(apply);
        expect(screen.getByRole("alert").textContent).toContain("unique");
        expect(onApply).not.toHaveBeenCalled();

        await user.clear(fields);
        await user.type(fields, "id,price");
        expect(screen.queryByRole("alert")).toBeNull();
        await user.click(apply);
        expect(onApply).toHaveBeenCalledWith(
            "select", expect.objectContaining({ fields: "id,price" })
        );
    });

    test("Applies valid HTTP configuration", async () => {

        const node = createDraftNode(
            "http", origin, "http"
        );

        const onApply = vi.fn();

        const user = userEvent.setup();

        render(
            <NodeConfigPanel
                node={node}
                onApply={onApply}
            />
        );

        await user.type(

            screen.getByLabelText("Request URL"),

            "https://dummyjson.com/products/1"

        );

        await user.type(

            screen.getByLabelText("Timeout (ms)"),

            "5000"

        );

        await user.click(
            screen.getByLabelText("Accept application/json")
        );

        await user.click(
            screen.getByRole("button", {
                name: "Apply changes"
            })
        );

        expect(onApply).toHaveBeenCalledTimes(1);

        expect(onApply).toHaveBeenCalledWith(

            "http",

            expect.objectContaining({

                url: "https://dummyjson.com/products/1",

                timeoutMs: "5000",

                acceptJson: true

            })

        );

    });


    test("Rejects unsupported HTTP URLs", async () => {

        const node = createDraftNode(
            "http", origin, "http"
        );

        const onApply = vi.fn();

        const user = userEvent.setup();

        render(
            <NodeConfigPanel
                node={node}
                onApply={onApply}
            />
        );

        await user.type(

            screen.getByLabelText("Request URL"),

            "https://example.com"

        );

        await user.click(
            screen.getByRole("button", {
                name: "Apply changes"
            })
        );

        expect(
            await screen.findByRole("alert")
        ).toBeTruthy();

        expect(onApply).not.toHaveBeenCalled();

    });


    test("Resets unapplied configuration changes", async () => {

        const node = createDraftNode(
            "output", origin, "output"
        );

        const onApply = vi.fn();

        const user = userEvent.setup();

        render(
            <NodeConfigPanel
                node={node}
                onApply={onApply}
            />
        );

        const input = screen.getByLabelText(
            "Output message"
        ) as HTMLTextAreaElement;

        await user.type(input, "Temporary message");

        expect(screen.getByRole("textbox", {
            name: "Output message",
            description: "17/2000 characters"
        })).toBe(input);

        await user.click(
            screen.getByRole("button", {
                name: "Reset"
            })
        );

        expect(input.value).toBe("");
        expect(screen.getByRole("textbox", {
            name: "Output message",
            description: "0/2000 characters"
        })).toBe(input);

        expect(onApply).not.toHaveBeenCalled();

        expect(
            (
                screen.getByRole("button", {
                    name: "Apply changes"
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);

    });


    test("Supports boolean condition values", async () => {

        const node = createDraftNode(
            "condition", origin, "condition"
        );

        const onApply = vi.fn();

        const user = userEvent.setup();

        render(
            <NodeConfigPanel
                node={node}
                onApply={onApply}
            />
        );

        await user.type(
            screen.getByLabelText("Field name"),
            "available"
        );

        await user.selectOptions(
            screen.getByLabelText("Comparison operator"),
            "eq"
        );

        await user.selectOptions(
            screen.getByLabelText("Value type"),
            "boolean"
        );

        await user.selectOptions(
            screen.getByLabelText("Comparison value"),
            "false"
        );

        await user.click(
            screen.getByRole("button", {
                name: "Apply changes"
            })
        );

        expect(onApply).toHaveBeenCalledWith(

            "condition",

            expect.objectContaining({

                field: "available",

                operator: "eq",

                valueType: "boolean",

                value: "false"

            })

        );

    });


    test("Rejects nonnumeric ordered comparisons", async () => {

        const node = createDraftNode(
            "condition", origin, "condition"
        );

        const onApply = vi.fn();

        const user = userEvent.setup();

        render(
            <NodeConfigPanel
                node={node}
                onApply={onApply}
            />
        );

        await user.selectOptions(
            screen.getByLabelText("Comparison operator"),
            "gt"
        );

        await user.selectOptions(
            screen.getByLabelText("Value type"),
            "string"
        );

        await user.type(
            screen.getByLabelText("Comparison value"),
            "100"
        );

        await user.click(
            screen.getByRole("button", {
                name: "Apply changes"
            })
        );

        expect(
            await screen.findByText(
                "Ordered comparisons require a numeric value."
            , { selector: "[role='alert'] span" })
        ).toBeTruthy();

        expect(onApply).not.toHaveBeenCalled();

    });

});
