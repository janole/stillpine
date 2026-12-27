import "./opening.ts";

import { requestedBackend, startFailureMessage } from "./backend.ts";

// The page's entry. It is small, so the cards or a scene's picture show while the game loads.

import("./main.ts").catch((error: unknown) =>
{
    console.error(error);
    const status = document.querySelector("#status");
    if (!status) {return;}
    status.textContent = startFailureMessage(requestedBackend(location.search), error);
    status.classList.add("failure");
    for (const above of document.querySelectorAll(".first-screen, .scene-cover, dialog[open]")) {above.remove();}
});
