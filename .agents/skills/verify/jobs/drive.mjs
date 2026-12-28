// The built app on a throwaway home, with a browser on it, for the jobs that act a card out.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

const tools = process.env.PROOF_TOOLS ?? NodePath.join(NodeOS.homedir(), ".cache/proof/tools");
const { chromium } = await import(NodePath.join(tools, "node_modules/playwright-core/index.mjs"));

export async function startApp() {
  const pictures = NodePath.join(process.env.WORK, "pictures");
  NodeFS.mkdirSync(pictures, { recursive: true });
  const wrong = [];
  const right = (what, ok, saw) => {
    if (ok) console.log(what);
    else wrong.push(`${what} (it was ${JSON.stringify(saw)?.slice(0, 300)})`);
  };
  const hash = (value) => NodeCrypto.createHash("sha256").update(value).digest("hex").slice(0, 12);
  const port = 20_000 + 2 * Math.floor(Math.random() * 12_000);
  const app = NodeChildProcess.spawn(
    process.execPath,
    [".agents/skills/verify/launch.mjs", String(port)],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let said = "";
  for (const out of [app.stdout, app.stderr]) out.on("data", (chunk) => (said += chunk));
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds * 5; i += 1) {
      if (await test()) return true;
      await new Promise((done) => setTimeout(done, 200));
    }
    return false;
  };
  let browser;
  const stop = async () => {
    await browser?.close();
    app.kill("SIGTERM");
  };
  try {
    if (!(await until(() => said.includes("ready on") || app.exitCode !== null, 60)))
      throw new Error("the app never started");
    if (app.exitCode !== null) throw new Error(`the app didn't start: ${said.slice(-1500)}`);
    const threads = JSON.parse(/threads (\{.*\})/.exec(said)[1]);
    const home = /home (\S+)/.exec(said)[1];
    browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      deviceScaleFactor: Number(process.env.SCALE ?? 1),
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/proof-sign-in`);
    await until(() => page.url().includes(threads["chief-of-staff"]), 15);
    const environment = new URL(page.url()).pathname.split("/")[1];
    const open = async (thread) => {
      await page.goto(`http://127.0.0.1:${port}/${environment}/${threads[thread]}`);
      await page.locator("[contenteditable=true]").last().waitFor({ timeout: 15_000 });
    };
    const words = () => page.locator("body").innerText();
    const card = (label) =>
      page.locator('form[data-v2-item-type="secret_request"]').filter({ hasText: label });
    const say = async (text) => {
      const box = page.locator("[contenteditable=true]").last();
      await box.click();
      await page.keyboard.insertText(text);
      await page.waitForTimeout(500);
      await until(async () => {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(700);
        return (await box.innerText().catch(() => "")).trim() === "";
      }, 10);
    };
    // Long conversations drop rows from the page, so what is finished or closed is read where it is kept.
    const stored = (query) => {
      const database = new NodeSqlite.DatabaseSync(
        NodePath.join(home, "userdata", "statev2.sqlite"),
        { readOnly: true },
      );
      try {
        return database.prepare(query).get(threads.plain)?.found;
      } finally {
        database.close();
      }
    };
    const turns = () =>
      stored(
        "SELECT count(*) AS found FROM orchestration_v2_projection_runs WHERE thread_id = ? AND status = 'completed'",
      );
    const callTool = async (tool, input) => {
      const before = turns();
      await say(`use ${tool} ${JSON.stringify(input)}`);
      return await until(() => turns() > before, 30);
    };
    // The pictures go in public pull requests, so they never name the computer that took them.
    const unnamed = () =>
      page.evaluate((host) => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode())
          if (walk.currentNode.data.toLowerCase().includes(host))
            walk.currentNode.data = "Shop computer";
      }, NodeOS.hostname().toLowerCase());
    const shot = async (name) => {
      await unnamed();
      await page.screenshot({ path: NodePath.join(pictures, `${name}.png`) });
    };
    const restart = async () => {
      app.kill("SIGHUP");
      await page.waitForTimeout(4000);
      await until(
        async () =>
          (await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`).catch(() => null))
            ?.ok,
        60,
      );
    };
    /** Every file the server wrote that holds one of the values, and whether the browser kept one. */
    const leaks = async (values) => {
      const found = [];
      // A short code turns up inside a timestamp or behind a duration's point, so it has to stand alone.
      const holds = (text, value) =>
        /^\d+$/.test(value)
          ? new RegExp(`(?<![\\d.])${value}(?!\\d)`).test(text)
          : text.includes(value);
      const look = (folder) => {
        for (const entry of NodeFS.readdirSync(folder, { withFileTypes: true })) {
          const path = NodePath.join(folder, entry.name);
          if (entry.isDirectory()) look(path);
          else if (entry.isFile()) {
            const text = NodeFS.readFileSync(path, "latin1");
            for (const value of values) if (holds(text, value)) found.push(path);
          }
        }
      };
      look(home);
      const state = JSON.stringify(await context.storageState({ indexedDB: true }));
      const session = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
      return { found, kept: values.some((value) => holds(state + session, value)) };
    };
    const finish = () => {
      if (wrong.length) console.error(`NOT TRUE: ${wrong.join("; ")}`);
      process.exit(wrong.length ? 1 : 0);
    };
    return {
      app,
      home,
      page,
      context,
      threads,
      pictures,
      right,
      hash,
      until,
      open,
      words,
      card,
      say,
      stored,
      callTool,
      unnamed,
      shot,
      restart,
      leaks,
      stop,
      finish,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
