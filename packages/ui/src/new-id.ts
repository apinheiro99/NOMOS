/** Random id. `crypto.randomUUID` only exists on HTTPS pages, and NOMOS is served over plain HTTP inside the network. */
export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("");
