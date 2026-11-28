#!/usr/bin/env node
//
// A flag button without the hardware: signs in as a button would and presses on each Enter, so
// the route can be tried against a mock race or a replay (docs/design/logins.md, "Flag
// buttons"). Prints each answer as a button's LED would show it.
//
// Usage: npm --prefix server run press -- <frequency MHz> [--name "Button R1"]
//          [--server http://localhost:3001] [--password <judge password>]
// The password can come from JUDGE_PASSWORD instead. Enter presses; q then Enter quits.

const readline = require("node:readline");
const crypto = require("node:crypto");

// The command line as { frequency, name, server, password }.
function parseArgs(argv) {
  const options = { name: null, server: "http://localhost:3001", password: process.env.JUDGE_PASSWORD || null };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--name" || flag === "--server" || flag === "--password") options[flag.slice(2)] = argv[(i += 1)];
    else positional.push(flag);
  }
  options.frequency = Number(positional[0]);
  options.name = options.name || `Button ${positional[0]}`;
  return options;
}

// One call to the API, answering { status, body }; an unreachable server answers status 0.
async function call(server, path, body, token = null) {
  try {
    const res = await fetch(`${server}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch (error) {
    return { status: 0, body: { error: { message: error.message } } };
  }
}

// Signs in as a device and answers the token, or exits with the server's reason.
async function signIn({ server, name, password }) {
  const { status, body } = await call(server, "/api/auth/sign-in", { name, password, device: true });
  if (status !== 200) {
    console.error(`Could not sign in: ${body?.error?.message || `no answer from ${server}`}`);
    process.exit(1);
  }
  console.log(`Signed in as "${name}" (${body.data.level}).`);
  return body.data.token;
}

// What the LED would show for one answer.
function describe({ status, body }) {
  if (status === 200) {
    const { flag, repeat } = body.data;
    return `${repeat ? "repeat" : "logged"}: flag #${flag.id} on pilot ${flag.pilotId} in heat ${flag.heatId}`;
  }
  if (status === 0) return `server unreachable: ${body.error.message}`;
  return `refused${body?.error?.code ? ` (${body.error.code})` : ""}: ${body?.error?.message || `HTTP ${status}`}`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!Number.isInteger(options.frequency) || !options.password) {
    console.error("Usage: npm --prefix server run press -- <frequency MHz> --password <judge password> [--name ...] [--server ...]");
    process.exit(1);
  }
  let token = await signIn(options);
  const boot = crypto.randomBytes(3).toString("hex");
  let presses = 0;
  console.log(`On ${options.frequency} MHz. Enter presses the button; q then Enter quits.`);

  const input = readline.createInterface({ input: process.stdin });
  for await (const line of input) {
    if (line.trim().toLowerCase() === "q") break;
    presses += 1;
    const press = { frequency: options.frequency, pressId: `${boot}-${presses}`, ageMs: 0 };
    let answer = await call(options.server, "/api/judging/button-press", press, token);
    if (answer.status === 401) {
      // The sign-in ended (idle, or the judge password changed): sign in again and retry the press.
      token = await signIn(options);
      answer = await call(options.server, "/api/judging/button-press", press, token);
    }
    console.log(describe(answer));
  }
  input.close();
}

main();
