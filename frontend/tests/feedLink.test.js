import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_MS, RETRY_MS, SILENT_MS, createFeedLink } from "../lib/feedLink";

// A page's link to the live feed: it comes back by itself after a restart or a dead network, and
// takes nothing from a connection it has given up.

let sockets;
let heard;
let states;
let link;

// A socket standing in for the browser's, opened and spoken to by the test.
class FakeSocket {
  constructor(url) {
    this.url = url;
    this.closed = false;
    sockets.push(this);
  }
  close() {
    this.closed = true;
  }
  say(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const passed = (ms) => vi.advanceTimersByTimeAsync(ms);
const latest = () => sockets.at(-1);

async function connected(urlOf = async () => "ws://feed") {
  link = createFeedLink({ urlOf, Socket: FakeSocket, onMessage: (message) => heard.push(message), onState: (state) => states.push(state) });
  await passed(0);
  latest()?.onopen?.();
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  heard = [];
  states = [];
});
afterEach(() => {
  link.close();
  vi.useRealTimers();
});

describe("a page's link to the feed", () => {
  it("connects again after the server goes, until it is back", async () => {
    await connected();
    latest().say({ status: 1 });
    latest().onclose();
    expect(states).toEqual(["connected", "disconnected"]);
    await passed(RETRY_MS);
    latest().onclose();
    await passed(RETRY_MS);
    expect(sockets).toHaveLength(3);
    latest().onopen();
    latest().say({ status: 2 });
    expect(states).toEqual(["connected", "disconnected", "connected"]);
    expect(heard).toEqual([{ status: 1 }, { status: 2 }]);
  });

  it("keeps trying while the server can't say where its feed is", async () => {
    let up = false;
    await connected(async () => {
      if (!up) throw new Error("down");
      return "ws://feed";
    });
    await passed(RETRY_MS);
    expect(sockets).toHaveLength(0);
    up = true;
    await passed(RETRY_MS);
    expect(sockets).toHaveLength(1);
  });

  it("gives up a connection gone silent without closing, as with a cable pulled, and hears no more from it", async () => {
    await connected();
    const first = latest();
    first.say({ heartbeat: true });
    await passed(SILENT_MS - 1000);
    first.say({ heartbeat: true });
    await passed(SILENT_MS - 1000);
    expect(sockets, "still hearing it").toHaveLength(1);
    await passed(2000 + RETRY_MS);
    expect(first.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    first.say({ status: "late" });
    expect(heard).not.toContainEqual({ status: "late" });
  });

  it("gives up a connection that never opens", async () => {
    link = createFeedLink({ urlOf: async () => "ws://feed", Socket: FakeSocket, onMessage: () => {}, onState: () => {} });
    await passed(CONNECT_MS + 1000 + RETRY_MS);
    expect(sockets.length).toBeGreaterThan(1);
    expect(sockets[0].closed).toBe(true);
  });

  it("stops for good when the page closes it", async () => {
    await connected();
    link.close();
    await passed(SILENT_MS + RETRY_MS * 3);
    expect(sockets).toHaveLength(1);
    expect(latest().closed).toBe(true);
  });
});
