import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { createSessionManager } from "../src/http/session-manager.js";

function setup({ idleTimeoutMs = 60_000, creds = { username: "u", password: "p" } } = {}) {
  const clients = [];
  const manager = createSessionManager({
    getCredentials: () => creds,
    createClient: () => {
      const client = { disconnects: 0, async disconnect() { this.disconnects++; } };
      clients.push(client);
      return client;
    },
    idleTimeoutMs,
  });
  return { manager, clients };
}

describe("createSessionManager", () => {
  it("reuses one client per user", async () => {
    const { manager, clients } = setup();
    const a = await manager.getOrCreateSession("user-a");
    assert.equal(await manager.getOrCreateSession("user-a"), a);
    assert.notEqual(await manager.getOrCreateSession("user-b"), a);
    assert.equal(clients.length, 2);
  });

  it("throws when the user has no credentials", async () => {
    const { manager } = setup({ creds: null });
    await assert.rejects(manager.getOrCreateSession("user-a"), /No AnyList credentials/);
  });

  it("disconnects the client when a session is evicted", async () => {
    const { manager, clients } = setup();
    await manager.getOrCreateSession("user-a");
    manager.evictSession("user-a");
    assert.equal(clients[0].disconnects, 1);

    await manager.getOrCreateSession("user-a");
    assert.equal(clients.length, 2);
    assert.equal(clients[1].disconnects, 0);
  });

  it("ignores evicting an unknown user", () => {
    const { manager } = setup();
    manager.evictSession("nobody");
  });

  it("disconnects the client when a session goes idle", async () => {
    const { manager, clients } = setup({ idleTimeoutMs: 10 });
    await manager.getOrCreateSession("user-a");
    await sleep(30);
    assert.equal(clients[0].disconnects, 1);

    await manager.getOrCreateSession("user-a");
    assert.equal(clients.length, 2);
    manager.evictSession("user-a");
  });

  it("keeps an active session alive", async () => {
    const { manager, clients } = setup({ idleTimeoutMs: 40 });
    await manager.getOrCreateSession("user-a");
    for (let i = 0; i < 4; i++) {
      await sleep(15);
      await manager.getOrCreateSession("user-a");
    }
    assert.equal(clients.length, 1);
    assert.equal(clients[0].disconnects, 0);
    manager.evictSession("user-a");
  });
});
