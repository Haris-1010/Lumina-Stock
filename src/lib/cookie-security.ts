// Cookies get the Secure flag in production, so browsers only send them over HTTPS.
// The offline (shop PC) install serves plain http:// on the local network, where a
// Secure cookie would be dropped and nobody could stay signed in; its installer sets
// COOKIE_SECURE=false. Cloud deployments leave it unset.
export function secureCookiesEnabled(): boolean {
  return process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false";
}
