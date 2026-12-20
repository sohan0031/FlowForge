import { afterEach } from "vitest";

import { cleanup } from "@testing-library/react";


afterEach(() => {

    cleanup();

});
// jsdom has dialog elements but lacks the native modal methods.
if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
}
