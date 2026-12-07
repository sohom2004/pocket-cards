/** Turns "example.com/me" into "https://example.com/me" so it isn't read as a path on this site. */
export const withScheme = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u.replace(/^\/+/, "")}`);
