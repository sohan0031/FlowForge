import { useState } from "react";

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

import userEvent from
    "@testing-library/user-event";

import PasswordField from
    "../src/features/auth/PasswordField";


function ControlledPasswordField() {

    const [password, setPassword] =
        useState("");


    return (

        <PasswordField

            id="test-password"

            value={password}

            autoComplete="current-password"

            disabled={false}

            error={undefined}

            onChange={setPassword}

        />

    );

}


function getPasswordInput(
    container: HTMLElement
): HTMLInputElement {

    const input =
        container.querySelector<HTMLInputElement>(
            "#test-password"
        );

    if (!input) {

        throw new Error(
            "Password input was not rendered."
        );

    }

    return input;

}


describe("PasswordField", () => {

    test("Hides password text by default", () => {

        const { container } = render(

            <ControlledPasswordField />

        );

        const input =
            getPasswordInput(container);

        expect(input.type).toBe("password");

        expect(input.autocomplete).toBe(
            "current-password"
        );

    });


    test("Accepts password input", async () => {

        const user = userEvent.setup();

        const { container } = render(

            <ControlledPasswordField />

        );

        const input =
            getPasswordInput(container);


        await user.type(

            input,

            "FlowForge-Test-Password"

        );


        expect(input.value).toBe(
            "FlowForge-Test-Password"
        );

    });


    test("Toggles password visibility", async () => {

        const user = userEvent.setup();

        const { container } = render(

            <ControlledPasswordField />

        );

        const input =
            getPasswordInput(container);

        const toggle =
            screen.getByRole("button");


        await user.type(input, "ExamplePassword");

        await user.click(toggle);


        expect(input.type).toBe("text");

        expect(input.value).toBe(
            "ExamplePassword"
        );


        await user.click(toggle);


        expect(input.type).toBe("password");

        expect(input.value).toBe(
            "ExamplePassword"
        );

    });


    test("Disables input during form submission", async () => {

        const user = userEvent.setup();

        const onChange = vi.fn();


        const { container } = render(

            <PasswordField

                id="test-password"

                value=""

                autoComplete="current-password"

                disabled={true}

                error={undefined}

                onChange={onChange}

            />

        );


        const input =
            getPasswordInput(container);

        expect(input.disabled).toBe(true);


        await user.type(input, "ExamplePassword");


        expect(onChange).not.toHaveBeenCalled();

    });


    test("Displays password validation errors", () => {

        const { container } = render(

            <PasswordField

                id="test-password"

                value=""

                autoComplete="current-password"

                disabled={false}

                error="Password is required."

                onChange={vi.fn()}

            />

        );


        const input =
            getPasswordInput(container);


        expect(

            screen.getByText(
                "Password is required."
            )

        ).toBeTruthy();


        expect(

            input.getAttribute("aria-invalid")

        ).toBe("true");

    });

});