const http = require("node:http");

// A stand-in for a WLED light, on a port of its own: it answers as WLED's JSON API does, keeps the state it is
// told, and lists each message in `told`. `restart()` is the light turned off and on, showing its own colours, and
// `busy` has it refuse everything, as a controller does when it has too much to do.
async function startWledStandIn({ mac = "a1b2c3d4e5f6", name = "WLED", leds = 74, port = 0, segments = 1 } = {}) {
  const fresh = () => ({
    on: true,
    bri: 128,
    pl: -1,
    seg: Array.from({ length: segments }, (_, id) => ({ id, len: leds / segments, on: true, frz: false, fx: 0, sx: 128, ix: 128, pal: 0, col: [[255, 160, 0], [0, 0, 0], [0, 0, 0]] })),
  });
  const light = { told: [], state: fresh(), busy: false, startedAt: Date.now() - 60_000 };
  let asked = 0;

  const apply = ({ on = light.state.on, seg = [] }) => {
    light.state = { ...light.state, on, seg: light.state.seg.map((was) => ({ ...was, ...seg.find(({ id }) => id === was.id) })) };
  };
  const server = http.createServer(async (req, res) => {
    asked += 1;
    light.most = Math.max(light.most ?? 0, asked);
    let text = "";
    for await (const part of req) text += part;
    asked -= 1;
    if (light.busy) return res.writeHead(503).end();
    if (req.method === "POST" && req.url === "/json/state") {
      light.told.push(JSON.parse(text));
      apply(JSON.parse(text));
      return res.end('{"success":true}');
    }
    if (req.url !== "/json/si") return res.writeHead(404).end();
    const info = { ver: "0.15.0", brand: "WLED", mac, name, leds: { count: leds }, uptime: Math.floor((Date.now() - light.startedAt) / 1000) };
    return res.end(JSON.stringify({ state: light.state, info }));
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));

  return Object.assign(light, {
    id: mac,
    address: `127.0.0.1:${server.address().port}`,
    restart() {
      light.state = fresh();
      light.startedAt = Date.now();
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
  });
}

module.exports = { startWledStandIn };
