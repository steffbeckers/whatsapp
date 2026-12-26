const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const monitor = require("../readiness");

test("a hung renderer fails closed and triggers one restart after two probes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const client = new EventEmitter();
  client.getState = async () => "CONNECTED";
  const restart = t.mock.fn();
  const check = monitor(client, restart);
  assert.equal(await check(), false);
  client.emit("ready");
  assert.equal(await check(), true);
  client.getState = t.mock.fn(() => new Promise(() => {}));
  const first = check();
  assert.equal(check(), first);
  t.mock.timers.tick(10000);
  assert.equal(await first, false);
  assert.equal(restart.mock.callCount(), 0);

  t.mock.timers.tick(50000);
  const second = check();
  t.mock.timers.tick(10000);
  assert.equal(await second, false);
  assert.equal(await check(), false);
  assert.equal(client.getState.mock.callCount(), 2);
  assert.equal(restart.mock.callCount(), 1);
});

test("slow initial sync is not mistaken for a dead browser", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const client = new EventEmitter();
  client.getState = async () => { throw new Error("Protocol timeout"); };
  const restart = t.mock.fn();
  const check = monitor(client, restart);
  client.emit("ready");
  assert.equal(await check(), false);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 0);
  t.mock.timers.tick(300000);
  assert.equal(await check(), false);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 1);
});

test("a successful probe clears a transient failure and logout disables probing", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const client = new EventEmitter();
  const restart = t.mock.fn();
  const check = monitor(client, restart);
  const fail = async () => { throw new Error("Protocol error"); };
  client.emit("ready");
  client.getState = fail;
  assert.equal(await check(), false);
  client.getState = async () => "CONNECTED";
  assert.equal(await check(), true);
  client.getState = fail;
  assert.equal(await check(), false);
  client.emit("disconnected");
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 0);
});
