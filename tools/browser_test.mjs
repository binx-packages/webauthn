/*
  browser_test.mjs: examples/shop.bx in a real Chrome, without a window, with
  Chrome's virtual authenticator. Needs Node 22 or newer, Chrome and binx:

    node tools/browser_test.mjs ["/path/to/chrome"]
*/
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const chrome = process.argv[2] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const examples = new URL("../examples/", import.meta.url).pathname;
const site = "http://localhost:28461";
const port = 28462;
const profile = mkdtempSync(join(tmpdir(), "webauthn-"));
const server = spawn("binx", ["run", "shop.bx"], { cwd: examples, stdio: ["ignore", "inherit", "inherit"], detached: true });
const browser = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--use-mock-keychain", "about:blank"], { stdio: "ignore" });

async function until(what, f) {
  for (let i = 0; i < 150; i++) {
    const v = await f().catch(() => undefined);
    if (v) return v;
    await wait(200);
  }
  throw new Error(`${what} didn't happen in 30 seconds`);
}

let failed = 0;
try {
  await until("the site's start", async () => (await fetch(site)).ok);
  const tab = await until("Chrome's start", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"));
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok) => { socket.onopen = ok; });
  const waiting = new Map();
  socket.onmessage = (m) => { const r = JSON.parse(m.data); waiting.get(r.id)?.(r); };
  let n = 0;
  const call = (method, params = {}) => new Promise((ok, no) => {
    waiting.set(++n, (r) => (r.error ? no(new Error(`${method}: ${r.error.message}`)) : ok(r.result)));
    socket.send(JSON.stringify({ id: n, method, params }));
  });
  const run = async (expression) => {
    const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const press = async (button, name) => {
    await run(`said.textContent = ""; document.getElementById("name").value = ${JSON.stringify(name)}; document.getElementById(${JSON.stringify(button)}).click()`);
    return until("an answer", () => run("said.textContent"));
  };
  const expect = (what, got, wanted) => {
    console.log(`${got === wanted ? "ok" : "FAILED"}: ${what}: ${got}`);
    if (got !== wanted) failed++;
  };

  await call("Page.enable");
  await call("Page.navigate", { url: site });
  await until("the page", () => run("!!document.getElementById('signin')"));
  await call("WebAuthn.enable");
  await call("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  expect("a new account", await press("register", "marie"), "Welcome, marie");
  expect("the same name again", await press("register", "marie"), "That didn't work");
  expect("signing in with the name", await press("signin", "marie"), "Hello again, marie");
  expect("signing in without it", await press("signin", ""), "Hello again, marie");

  // The same good answer sent twice.
  const twice = await run(`(async () => {
    const o = await (await post("/sign-in/begin", "marie")).json();
    const c = JSON.stringify(await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(o) }));
    const send = async () => (await fetch("/sign-in/finish", { method: "POST", body: c })).status;
    return [await send(), await send()].join(" ");
  })()`);
  expect("an answer sent twice", twice, "200 400");
  socket.close();
} catch (e) {
  console.log("FAILED:", e.message);
  failed++;
} finally {
  try {
    process.kill(-server.pid);
  } catch {
    // It had already stopped.
  }
  browser.kill();
  await wait(1000);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exit(failed ? 1 : 0);
