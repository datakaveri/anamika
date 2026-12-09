/** Proves a junk stored token is no longer treated as a usable session. */
import { isLikelyJwt, isTokenExpired, decodeJwtPayload } from "../src/utils/authStorage";

const b64u = (o: object) =>
  Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"");
const jwt = (payload: object) => `${b64u({alg:"RS256"})}.${b64u(payload)}.sig`;

const now = Math.floor(Date.now()/1000);
// A payload guaranteed to contain '-' or '_' once base64url-encoded, which plain atob() chokes on.
const realistic = jwt({ sub:"user-123", exp: now+3600, scope:"a>b?c/d+e~f", email:"x@y.z" });

const cases: [string, string][] = [
  ["junk placeholder '1'", "1"],
  ["empty string", ""],
  ["two-part token", "aaa.bbb"],
  ["valid JWT (base64url chars)", realistic],
  ["expired JWT", jwt({ sub:"u", exp: now-10 })],
];

for (const [label, tok] of cases) {
  const usable = isLikelyJwt(tok) && !isTokenExpired(tok);
  console.log(
    label.padEnd(30),
    "likelyJwt=" + String(isLikelyJwt(tok)).padEnd(5),
    "expired=" + String(isTokenExpired(tok)).padEnd(5),
    "USABLE=" + usable
  );
}
console.log("\nbase64url payload decodes:", decodeJwtPayload(realistic)?.scope);
