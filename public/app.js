const $ = s => document.querySelector(s);
let csrf = null;
const fmt = n => Number(n || 0).toLocaleString("de-DE");
const sats = n => `${fmt(n)} sats`;
function setText(id, text) { $(id).textContent = text; }
async function api(url, options = {}) {
  options.headers = {...options.headers, ...(csrf ? {"x-csrf-token": csrf} : {})};
  const response = await fetch(url, options);
  if (response.status === 302 || response.status === 401) return location = "/login";
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unbekannter Fehler");
  return data;
}
async function refresh() {
  try {
    csrf = document.cookie.match(/csrf=([^;]+)/)?.[1] || csrf;
    const data = await api("/api/status");
    const info = data.info || {}, channels = data.channels || {}, balance = data.balance || {};
    setText("#alias", info.alias || "Fir3trap ⚡🔥");
    setText("#version", info.version || "LND");
    setText("#sync", info.synced_to_chain ? "Synchron" : "Synchronisiert…");
    setText("#blocks", `${fmt(info.block_height)} Blöcke`);
    setText("#channels", fmt((channels.channels || []).length));
    setText("#peers", `${fmt((data.peers?.peers || []).length)} Peers`);
    setText("#balance", sats(balance.local_balance?.sat || 0));
    setText("#capacity", `Kapazität ${sats(balance.sum_of_channels?.sat || 0)}`);
    const unlocked = !!data.wallet;
    setText("#wallet-pill", unlocked ? "Entsperrt" : "Gesperrt");
    $("#wallet-pill").className = `pill ${unlocked ? "good" : "warn"}`;
    setText("#wallet-status", unlocked ? "Bereit" : "Gesperrt");
    setText("#lnd-status", info.identity_pubkey ? "Online" : "Wartet");
    setText("#bitcoin-status", info.synced_to_chain ? "Synchron" : "Sync läuft");
    setText("#pubkey", info.identity_pubkey ? `${info.identity_pubkey.slice(0, 10)}…${info.identity_pubkey.slice(-6)}` : "–");
    $("#node-dot").className = "dot good";
    setText("#node-state", "Node online");
    $("#global-error").textContent = data.errors.length ? data.errors.join(" · ") : "";
  } catch (error) {
    $("#node-dot").className = "dot bad";
    setText("#node-state", "Node nicht erreichbar");
    $("#global-error").textContent = error.message;
  }
}
$("#unlock").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("#unlock-button"), message = $("#unlock-message");
  button.disabled = true; message.textContent = "Entsperre…";
  try {
    await api("/api/unlock", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({walletPassword: event.target.walletPassword.value})});
    event.target.reset(); message.textContent = "Wallet erfolgreich entsperrt."; message.className = "message good-text"; await refresh();
  } catch (error) { message.textContent = error.message; message.className = "message error"; }
  finally { button.disabled = false; }
});
$("#refresh").addEventListener("click", refresh);
$("#logout").addEventListener("click", () => api("/api/logout", {method: "POST"}).then(() => location = "/login"));
refresh();
setInterval(refresh, 30000);
