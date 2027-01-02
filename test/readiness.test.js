const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const vm = require("node:vm");
const monitor = require("../readiness");

const minute = 60000;

function setup(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"] });
  const client = new EventEmitter();
  const restart = t.mock.fn();
  const sync = t.mock.fn(() => client.emit("ready"));
  const bus = { socketState: "CONNECTED" };
  const socket = { hasSynced: true };
  const window = {
    require: (name) => ({
      WAWebBackendEventBus: { BackendEventBus: bus },
      WAWebSocketModel: { Socket: socket },
    })[name],
    _wwjsListeners: [{}],
    WWebJS: { getChat() {}, sendMessage() {} },
    onAppStateHasSyncedEvent: sync,
  };
  client.pupPage = {
    evaluate: t.mock.fn((fn, recover) =>
      vm.runInNewContext(`(${fn})(recover)`, { window, recover })),
  };
  const check = monitor(client, restart);
  return { client, bus, socket, window, check, restart, sync };
}

test("a missed ready event is recovered through the existing synchronized session", async (t) => {
  const { check, restart, sync } = setup(t);
  assert.equal(await check(), false);
  assert.equal(sync.mock.callCount(), 0);
  t.mock.timers.tick(minute);
  assert.equal(await check(), true);
  assert.equal(await check(), true);
  assert.equal(sync.mock.callCount(), 1);
  assert.equal(restart.mock.callCount(), 0);
});

test("recovery requires sync, a usable bridge and the actual ready event", async (t) => {
  const { client, socket, window, check, sync } = setup(t);
  client.emit("authenticated");
  socket.hasSynced = false;
  t.mock.timers.tick(2 * minute);
  assert.equal(await check(), false);
  socket.hasSynced = true;
  const bridge = window.WWebJS;
  window.WWebJS = undefined;
  assert.equal(await check(), false);
  assert.equal(sync.mock.callCount(), 0);
  window.WWebJS = bridge;
  window.onAppStateHasSyncedEvent = () => {};
  assert.equal(await check(), false);
  client.emit("ready");
  assert.equal(await check(), true);
  client.emit("disconnected");
  assert.equal(await check(), false);
});

test("the periodic check restarts a stalled launch even if ready never fires", async (t) => {
  const { client, check, restart } = setup(t);
  client.pupPage = undefined;
  t.mock.timers.tick(9 * minute);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 0);
  t.mock.timers.tick(minute);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(restart.mock.callCount(), 1);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 1);
});

test("an unpaired phone can wait for a QR scan without a restart loop", async (t) => {
  const { client, bus, check, restart, sync } = setup(t);
  client.emit("disconnected", "LOGOUT");
  for (const state of ["UNPAIRED", "UNPAIRED_IDLE"]) {
    bus.socketState = state;
    t.mock.timers.tick(15 * minute);
    assert.equal(await check(), false);
  }
  assert.equal(restart.mock.callCount(), 0);
  assert.equal(sync.mock.callCount(), 0);
});

test("a stuck OPENING state or disconnect after startup cannot persist indefinitely", async (t) => {
  const { client, check, restart, bus } = setup(t);
  client.emit("ready");
  assert.equal(await check(), true);
  bus.socketState = "OPENING";
  client.emit("disconnected");
  t.mock.timers.tick(2 * minute);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 0);
  t.mock.timers.tick(minute);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 1);
});

test("concurrent checks share one deadline and slow probes can recover", async (t) => {
  const { client, check, restart } = setup(t);
  client.emit("ready");
  assert.equal(await check(), true);
  const evaluate = client.pupPage.evaluate;
  client.pupPage.evaluate = t.mock.fn(() => new Promise(() => {}));
  const first = check();
  assert.equal(check(), first);
  t.mock.timers.tick(10000);
  assert.equal(await first, false);
  assert.equal(client.pupPage.evaluate.mock.callCount(), 1);
  client.pupPage.evaluate = evaluate;
  t.mock.timers.tick(2 * minute);
  assert.equal(await check(), true);
  client.pupPage.evaluate = async () => { throw new Error("Protocol timeout"); };
  t.mock.timers.tick(minute);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 0);
  t.mock.timers.tick(2 * minute);
  assert.equal(await check(), false);
  assert.equal(restart.mock.callCount(), 1);
});
