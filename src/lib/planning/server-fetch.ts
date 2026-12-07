import "server-only";
import type { FetchFn } from "./arcgis.ts";

/** The fetch the app's planning lookups use: never cached, so every lookup reads the services as they are now. */
export const serverFetch: FetchFn = (url, init) => fetch(url, { signal: init?.signal, cache: "no-store" });
