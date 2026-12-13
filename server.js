const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const https = require("node:https");

const PORT = Number(process.env.PORT || 8088);
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || "";
const LND_URL = new URL(process.env.LND_REST_URL || "https://lnd:8080");
const LND_CERT_FILE = process.env.LND_CERT_FILE || "/lnd/tls.cert";
const LND_MACAROON_FILE = process.env.LND_MACAROON_FILE || "/lnd/data/chain/bitcoin/mainnet/admin.macaroon";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const PUBLIC = path.join(__dirname, "public");
const sessions = new Map();
const unlockAttempts = new Map();

if (!DASHBOARD_PASSWORD || !SESSION_SECRET) throw new Error("DASHBOARD_PASSWORD and SESSION_SECRET are required");
const cert = fs.readFileSync(LND_CERT_FILE);
const macaroon = fs.readFileSync(LND_MACAROON_FILE).toString("hex");

function safeEqual(a, b) { const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b)); return aa.length === bb.length && crypto.timingSafeEqual(aa, bb); }
function sign(value) { return crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("base64url"); }
function makeSession() { const id = crypto.randomBytes(32).toString("base64url"); const csrf = crypto.randomBytes(24).toString("base64url"); sessions.set(id, {csrf, created: Date.now()}); return {id, csrf}; }
function sessionFrom(req) {
  const raw = req.headers.cookie || ""; const match = raw.match(/(?:^|; )session=([^;]+)/); if (!match) return null;
  const [id, signature] = decodeURIComponent(match[1]).split("."); if (!id || !signature || !safeEqual(signature, sign(id))) return null;
  const session = sessions.get(id); if (!session || Date.now() - session.created > 8 * 60 * 60 * 1000) return null; return {id, ...session};
}
function setCookie(res, name, value, maxAge = 8 * 60 * 60) { res.setHeader("Set-Cookie", `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict; Path=/`); }
function send(res, status, body, type = "application/json") { res.writeHead(status, {"Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store"}); res.end(type === "application/json" ? JSON.stringify(body) : body); }
function redirect(res, location) { res.writeHead(302, {Location: location, "Cache-Control": "no-store"}); res.end(); }
function lndRequest(method, requestPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const request = https.request({hostname: LND_URL.hostname, port: LND_URL.port || 443, path: requestPath, method, cert, rejectUnauthorized: false,
      headers: {"Grpc-Metadata-macaroon": macaroon, "Content-Type": "application/json", ...(payload ? {"Content-Length": Buffer.byteLength(payload)} : {})}}, response => {
      let data = ""; response.setEncoding("utf8"); response.on("data", chunk => {data += chunk;}); response.on("end", () => {
        let parsed; try {parsed = data ? JSON.parse(data) : {};} catch {parsed = {raw: data};}
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(parsed); else reject(Object.assign(new Error(parsed.message || `LND returned ${response.statusCode}`), {statusCode: response.statusCode}));
      });
    });
    request.setTimeout(8000, () => request.destroy(new Error("LND request timed out"))); request.on("error", reject); if (payload) request.write(payload); request.end();
  });
}
async function nodeStatus() {
  const [info, wallet, channels, peers, balance] = await Promise.allSettled([
    lndRequest("GET", "/v1/getinfo"), lndRequest("GET", "/v1/balance/blockchain"),
    lndRequest("GET", "/v1/channels?active_only=false&inactive_only=false&public_only=false&private_only=false"),
    lndRequest("GET", "/v1/peers"), lndRequest("GET", "/v1/balance/channels")
  ]);
  const value = item => item.status === "fulfilled" ? item.value : null;
  return {info: value(info), wallet: value(wallet), channels: value(channels), peers: value(peers), balance: value(balance), errors: [info,wallet,channels,peers,balance].filter(item => item.status === "rejected").map(item => item.reason?.message || "LND request failed")};
}
function authorized(req, res) { const session = sessionFrom(req); if (!session) {redirect(res, "/login"); return null;} return session; }
function body(req) { return new Promise((resolve, reject) => { let data = ""; req.on("data", chunk => {data += chunk; if (data.length > 16 * 1024) req.destroy(new Error("request too large"));}); req.on("end", () => {try {resolve(data ? JSON.parse(data) : {});} catch {reject(new Error("invalid JSON"));}}); req.on("error", reject); }); }
function unlockAllowed(ip) { const now = Date.now(); const recent = (unlockAttempts.get(ip) || []).filter(t => now - t < 10 * 60 * 1000); unlockAttempts.set(ip, recent); return recent.length < 5; }

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/healthz") return send(res, 200, {ok: true});
    if (req.method === "GET" && req.url === "/login") return send(res, 200, fs.readFileSync(path.join(PUBLIC, "login.html")), "text/html");
    if (req.method === "POST" && req.url === "/api/login") { const data = await body(req); if (!safeEqual(data.password || "", DASHBOARD_PASSWORD)) return send(res, 401, {error: "Anmeldung fehlgeschlagen"}); const session = makeSession(); res.setHeader("Set-Cookie", [`session=${encodeURIComponent(`${session.id}.${sign(session.id)}`)}; Max-Age=28800; HttpOnly; SameSite=Strict; Path=/`, `csrf=${encodeURIComponent(session.csrf)}; Max-Age=28800; SameSite=Strict; Path=/`]); return send(res, 200, {ok: true}); }
    if (req.method === "POST" && req.url === "/api/logout") { const session = sessionFrom(req); if (session) sessions.delete(session.id); setCookie(res, "session", "", 0); return send(res, 200, {ok: true}); }
    if (req.method === "GET" && req.url === "/") { if (!authorized(req, res)) return; return send(res, 200, fs.readFileSync(path.join(PUBLIC, "index.html")), "text/html"); }
    if (req.url === "/app.js" || req.url === "/styles.css") { const file = path.join(PUBLIC, req.url.slice(1)); if (!file.startsWith(PUBLIC)) return send(res, 404, {error: "not found"}); return send(res, 200, fs.readFileSync(file), req.url.endsWith(".js") ? "application/javascript" : "text/css"); }
    const session = authorized(req, res); if (!session) return;
    if (req.headers["x-csrf-token"] !== session.csrf) return send(res, 403, {error: "CSRF-Prüfung fehlgeschlagen"});
    if (req.method === "GET" && req.url === "/api/status") return send(res, 200, await nodeStatus());
    if (req.method === "POST" && req.url === "/api/unlock") {
      const ip = req.socket.remoteAddress || "unknown"; if (!unlockAllowed(ip)) return send(res, 429, {error: "Zu viele Versuche. Bitte zehn Minuten warten."}); unlockAttempts.get(ip).push(Date.now());
      const data = await body(req); if (!data.walletPassword || typeof data.walletPassword !== "string" || data.walletPassword.length > 512) return send(res, 400, {error: "Wallet-Passwort fehlt oder ist ungültig."});
      try {
        await lndRequest("POST", "/v1/unlockwallet", {wallet_password: Buffer.from(data.walletPassword, "utf8").toString("base64")});
      } catch (error) {
        if (/already unlocked|no longer available/i.test(error.message)) return send(res, 409, {error: "Wallet ist bereits entsperrt."});
        if (/invalid password|incorrect password|wrong password/i.test(error.message)) return send(res, 401, {error: "Wallet-Passwort ist falsch."});
        throw error;
      }
      return send(res, 200, {ok: true, message: "Wallet wurde entsperrt."});
    }
    return send(res, 404, {error: "not found"});
  } catch (error) { console.error(`${req.method} ${req.url}: ${error.message}`); return send(res, error.statusCode === 401 ? 401 : 502, {error: "Anfrage konnte nicht verarbeitet werden."}); }
});
server.listen(PORT, "0.0.0.0", () => console.log(`fir3traps dashboard listening on ${PORT}`));
