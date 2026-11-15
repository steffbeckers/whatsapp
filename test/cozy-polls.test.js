const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { test } = require("node:test");
const vm = require("node:vm");
const express = require("express");
const { Message, Poll } = require("whatsapp-web.js");

const chatId = "cozy-test@g.us";
const serializedId = `true_${chatId}_POLL123`;

// Exercise the real Message.pin(), replacing only its browser boundary.
test("pinning supports the new WhatsApp $1 message ID format", async () => {
  let pinnedId;
  const message = new Message({
    pupPage: {
      async evaluate(action, ...args) {
        return vm.runInNewContext(`(${action})(...args)`, {
          args,
          window: { WWebJS: { pinUnpinMsgAction: async (id) => {
            pinnedId = id;
            return id === serializedId;
          } } },
        });
      },
    },
  }, { id: { fromMe: true, remote: chatId, id: "POLL123", $1: serializedId } });

  assert.equal(await message.pin(129600), true);
  assert.equal(pinnedId, serializedId);
});

async function startApp(t, { pinResult = true, pinError, ready = true } = {}) {
  const app = express();
  app.listen = () => {};
  const logs = [];
  const sends = [];
  const pins = [];
  let client;

  class TestClient extends EventEmitter {
    constructor() {
      super();
      client = this;
      this.pupPage = {
        async evaluate(action, ...args) {
          return vm.runInNewContext(`(${action})(...args)`, {
            args,
            window: { WWebJS: { pinUnpinMsgAction: async (id, action, duration) => {
              pins.push({ id, action, duration });
              if (pinError) throw pinError;
              return pinResult;
            } } },
          });
        },
      };
    }
    initialize() {}
    async sendMessage(chatId, poll, options) {
      sends.push({ chatId, poll, options });
      return new Message(this, {
        id: { fromMe: true, remote: chatId, id: "POLL123", _serialized: serializedId },
        t: 1794740400,
        type: "poll_creation",
        pollName: poll.pollName,
      });
    }
  }

  vm.compileFunction(readFileSync(require.resolve("../main.js"), "utf8"),
    ["require", "process", "console"], { filename: "main.js" })(
    (name) => {
      if (name === "whatsapp-web.js") return { Client: TestClient, Poll, LocalAuth: class {} };
      if (name === "express") return Object.assign(() => app, { json: express.json });
      return require(name);
    },
    { env: { API_KEY: "test-key", COZY_POLL_CHAT_ID: chatId } },
    { log: (...args) => logs.push(args.join(" ")), warn() {}, error() {} },
  );

  if (ready) client.emit("ready");
  const server = createServer(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    logs, sends, pins,
    request: (path) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      headers: { "x-api-key": "test-key" },
    }),
  };
}

for (const day of ["monday", "zunday"]) {
  const path = `/send-cozy-${day}-poll`;

  test(`${day}: waits for sending before pinning the poll for 36 hours`, async (t) => {
    const app = await startApp(t);
    const response = await app.request(path);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "sent", id: "POLL123", timestamp: 1794740400 });
    assert.equal(app.sends.length, 1);
    assert.equal(app.sends[0].chatId, chatId);
    assert.equal(app.sends[0].options?.waitUntilMsgSent, true);
    assert.deepEqual(app.pins, [{ id: serializedId, action: 1, duration: 129600 }]);
  });

  test(`${day}: reports a rejected pin instead of claiming success`, async (t) => {
    const app = await startApp(t, { pinResult: false });
    const response = await app.request(path);
    assert.equal(response.status, 500);
    assert.match((await response.json()).details, /pin/i);
    assert.equal(app.logs.some((line) => line.endsWith("poll pinned")), false);
    assert.equal(app.sends.length, 1);
  });

  test(`${day}: reports a pin exception without resending the poll`, async (t) => {
    const app = await startApp(t, { pinError: new Error("Pin permission denied") });
    const response = await app.request(path);
    assert.equal(response.status, 500);
    assert.equal((await response.json()).details, "Pin permission denied");
    assert.equal(app.sends.length, 1);
  });

  test(`${day}: sends nothing before WhatsApp is ready`, async (t) => {
    const app = await startApp(t, { ready: false });
    assert.equal((await app.request(path)).status, 503);
    assert.equal(app.sends.length, 0);
    assert.equal(app.pins.length, 0);
  });
}
