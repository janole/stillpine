import { blackCoat, greyCoat, redCoat, silverCoat } from "./husky-coat.ts";
import type { Look } from "./husky-dog.ts";

// Who is in the team: four huskies told apart by coat and eyes, and by how they wait for the start.

/** One dog of the team. While it waits it goes through its own pastimes, which are moves of `husky-moves.ts`. */
export interface TeamLook extends Look { name: string; waits: readonly string[] }

const [blue, amber, brown] = ["#8fc7e8", "#b98238", "#5b3417"];
/** Front left, front right, then the pair at the sled. */
export const teamLooks: readonly TeamLook[] = [
    { name: "black", coat: blackCoat, eyes: [blue, blue], waits: ["wag", "look", "stand"] },
    { name: "red", coat: redCoat, eyes: [amber, amber], nose: "#4a2a20", waits: ["sit", "sit", "look"] },
    { name: "grey", coat: greyCoat, eyes: [blue, blue], waits: ["look", "wag", "bow", "stand"] },
    // One eye of each colour, as huskies often have.
    { name: "silver", coat: silverCoat, eyes: [blue, brown], waits: ["sit", "howl", "sit", "wag"] },
];
