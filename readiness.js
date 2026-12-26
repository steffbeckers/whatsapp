// Docker restarts Node when Chromium stops responding. Never replay a send:
// a missing response does not tell us whether WhatsApp accepted the message.
module.exports = function monitor(client, restart) {
  let active = false;
  let failures = 0;
  let pending;
  let restarting = false;
  let startupDeadline = 0;

  client.on("ready", () => {
    active = true;
    failures = 0;
    // On the NAS the initial sync can keep the renderer busy for minutes.
    startupDeadline = Date.now() + 5 * 60000;
  });
  client.on("disconnected", () => {
    active = false;
  });

  async function probe() {
    let timer;
    try {
      const state = await Promise.race([
        client.getState(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Chromium unresponsive")), 10000);
        }),
      ]);
      failures = 0;
      if (state === "CONNECTED") startupDeadline = 0;
      return active && state === "CONNECTED";
    } catch (error) {
      if (active && Date.now() >= startupDeadline && ++failures >= 2) {
        restarting = true;
        restart(error);
      }
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function isReady() {
    if (!active || restarting) return Promise.resolve(false);
    // Concurrent health checks and polls share a single browser round trip.
    pending ??= probe().finally(() => { pending = undefined; });
    return pending;
  }

  setInterval(isReady, 60000).unref();
  return isReady;
};
