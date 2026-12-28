import { execFileSync } from "node:child_process";

/** The commit a build is made from, with "-dirty" for local changes; "unknown" outside a checkout. */
export function buildName()
{
    try {return execFileSync("git", ["describe", "--always", "--dirty", "--exclude", "*"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();}
    catch {return "unknown";}
}
