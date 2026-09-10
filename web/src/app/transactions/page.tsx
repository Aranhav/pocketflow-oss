/**
 * Activity now lives at "/" -- the app opens on it for everyone. This keeps
 * every existing link, bookmark and account deep link ("/transactions?accountId=...")
 * working by rendering the same screen here.
 */
export { default } from "../page";
