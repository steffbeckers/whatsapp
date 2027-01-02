const MINUTE = 60000;

// Runs in Chromium. A connected socket alone doesn't mean the chat store or
// whatsapp-web.js has finished loading.
async function inspectSession(recover) {
  const state = window.require?.("WAWebBackendEventBus")?.BackendEventBus?.socketState;
  if (state !== "CONNECTED") return state;
  const socket = window.require("WAWebSocketModel")?.Socket;
  if (!socket?.hasSynced || !window.WWebJS?.getChat || !window.WWebJS?.sendMessage) {
    return "SYNCING";
  }

  // On a restored session the bridge can already exist when the sync listener
  // is attached. Replay the library's sync callback, never a message or poll.
  if (recover && window._wwjsListeners?.length && window.onAppStateHasSyncedEvent) {
    await window.onAppStateHasSyncedEvent();
  }
  return state;
}

module.exports = function monitor(client, restart) {
  let ready = false;
  let pending;
  let restarting = false;
  let recoverAfter = Date.now() + MINUTE;
  let deadline = Date.now() + 10 * MINUTE;

  client.on("ready", () => { ready = true; });
  client.on("authenticated", () => { recoverAfter = Date.now() + MINUTE; });
  client.on("disconnected", () => {
    ready = false;
    recoverAfter = Date.now() + MINUTE;
  });

  async function probe() {
    let timer;
    let reason;
    try {
      const recover = !ready && Date.now() >= recoverAfter;
      const state = await Promise.race([
        client.pupPage?.evaluate(inspectSession, recover),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Chromium unresponsive")), 10000);
        }),
      ]);

      if (state === "UNPAIRED" || state === "UNPAIRED_IDLE") {
        // Waiting for a human to pair the phone is not a browser failure.
        ready = false;
        deadline = Date.now() + 10 * MINUTE;
        return false;
      }
      if (ready && state === "CONNECTED") {
        deadline = Date.now() + 3 * MINUTE;
        return true;
      }
      reason = new Error(`WhatsApp stalled (state=${state ?? "starting"}, ready=${ready})`);
    } catch (error) {
      reason = error;
    } finally {
      clearTimeout(timer);
    }

    // Count elapsed time, not requests. A burst of health checks must not
    // restart a slow NAS. The first deadline starts before any ready event.
    if (Date.now() >= deadline) {
      restarting = true;
      restart(reason);
    }
    return false;
  }

  function isReady() {
    if (restarting) return Promise.resolve(false);
    pending ??= probe().finally(() => { pending = undefined; });
    return pending;
  }

  setInterval(isReady, MINUTE).unref();
  return isReady;
};
