import "./opening.ts";

import { requestedBackend, startFailureMessage } from "./backend.ts";
import { wantsBenchmark } from "./benchmark-suite.ts";

// The page's entry. It is small, so the cards or a scene's picture show while the game loads.
// `?benchmark` opens the benchmark's page instead, which loads the game only for a case it runs.

function explain(error: unknown): void
{
    console.error(error);
    const status = document.querySelector("#status");
    if (!status) {return;}
    status.textContent = startFailureMessage(requestedBackend(location.search), error);
    status.classList.add("failure");
    for (const above of document.querySelectorAll(".first-screen, .scene-cover, dialog[open]")) {above.remove();}
}

const loadGame = (): void => { import("./main.ts").catch(explain); };

if (wantsBenchmark(location.search)) {import("./benchmark.ts").then(({ openBenchmark }) => openBenchmark(loadGame)).catch(explain);}
else {loadGame();}
