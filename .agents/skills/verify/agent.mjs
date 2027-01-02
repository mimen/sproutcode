// A stand-in coding agent, spoken to the way T3 Code speaks to any agent (ACP over stdin). It costs
// nothing. "use <tool> <json>" makes it call one of T3 Code's own agent tools and repeat the answer.
// Handed a secret, it uses it and says only a hash of it. While the file "hold" is in its home, an
// answered card keeps it at work until the file "next" says which tools to call, one JSON line each.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";

const model = {
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: "made-up",
  options: [{ value: "made-up", name: "Made up" }],
};
const servers = new Map();
let sessions = 0;
const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const say = (sessionId, text) =>
  send({
    method: "session/update",
    params: {
      sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
    },
  });

/** One tool call through the bridge program T3 Code gives every agent, with this session's credential. */
async function callT3Tool(server, name, args) {
  const bridge = NodeChildProcess.spawn(server.command, server.args, {
    env: {
      ...process.env,
      ...Object.fromEntries((server.env ?? []).map((entry) => [entry.name, entry.value])),
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const answers = new Map();
  NodeReadline.createInterface({ input: bridge.stdout }).on("line", (text) => {
    if (!text.startsWith("{")) return;
    const message = JSON.parse(text);
    answers.get(message.id)?.(message);
  });
  const tell = (message) =>
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const ask = (id, method, params) =>
    new Promise((done, fail) => {
      answers.set(id, done);
      setTimeout(() => fail(new Error(`T3 Code's bridge never answered ${method}`)), 20_000);
      tell({ id, method, params });
    });
  try {
    await ask(1, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "made-up", version: "1" },
    });
    tell({ method: "notifications/initialized" });
    const body = await ask(2, "tools/call", { name, arguments: args });
    const words = body.result?.content?.map((part) => part.text ?? "").join(" ");
    const refused = body.error !== undefined || body.result?.isError === true;
    return `${refused ? "TOOL REFUSED" : "TOOL ANSWERED"} ${(words ?? JSON.stringify(body)).slice(0, 400)}`;
  } finally {
    bridge.kill();
  }
}

const home = process.env.HOME ?? "";
/** Stays in its turn, as an agent does while it tries a password, then does what "next" says. */
async function workOn(server, text) {
  const got = /^\w+: \/.+$/m.test(text) ? await spendSecret(server, text) : "PRESSED";
  const own = text
    .split("The card is still open")[0]
    .replaceAll(/ Save it there yourself\..*$/gm, "");
  const picked = [...own.matchAll(/^([A-Z][\w ]{1,23}): (.+)$/gm)].map(([line]) => line);
  const next = NodePath.join(home, "next");
  const linger = NodePath.join(home, "linger");
  const id = /turn-item:secret-request:[0-9a-f]+/.exec(text)[0];
  const said = [];
  // While "linger" is there, the same turn takes one "next" after another.
  do {
    for (let tries = 0; !NodeFS.existsSync(next); tries += 1) {
      if (said.length > 0 && !NodeFS.existsSync(linger))
        return [got, ...picked, ...said].join(" | ");
      if (tries > 600) return `${got} GAVE UP`;
      await new Promise((done) => setTimeout(done, 100));
    }
    const calls = NodeFS.readFileSync(next, "utf8").split("\n").filter(Boolean);
    NodeFS.rmSync(next);
    for (const call of calls) {
      const [name, args] = JSON.parse(call.replaceAll("$ID", id));
      if (args.revision === "$REV") args.revision = Number(/revision (\d+) and/.exec(text)[1]);
      said.push(await callT3Tool(server, name, args));
    }
  } while (NodeFS.existsSync(linger));
  return [got, ...picked, ...said].join(" | ");
}

/** What it does with an answered secure card: reads the file, or spends the ref on a T3 tool. */
async function spendSecret(server, text) {
  if (text.startsWith("[Secret declined")) return "WENT ON WITHOUT IT";
  const file = /^\w+: (\/.+)$/m.exec(text)?.[1];
  if (file) {
    const value = NodeFS.readFileSync(file);
    return `USED FILE ${NodeCrypto.createHash("sha256").update(value).digest("hex").slice(0, 12)}`;
  }
  const secretRef = /secret-ref:[0-9a-f]{32}/.exec(text)?.[0];
  const answer = await callT3Tool(server, "t3_mcp_server_update", {
    name: "lantern-parts",
    server: {
      url: "https://parts.example.invalid/mcp",
      headers: { "X-Key": { secretRef } },
    },
  });
  return `USED REF ${answer}`;
}

/** The card stays open until its agent says how it went. */
async function spendAndClose(server, text) {
  const used = await spendSecret(server, text);
  const revision = /revision (\d+) and settledAs/.exec(text)?.[1];
  if (revision)
    await callT3Tool(server, "t3_update_request", {
      requestId: /turn-item:secret-request:[0-9a-f]+/.exec(text)[0],
      revision: Number(revision),
      settledAs: "Saved",
    });
  return used;
}

/** Its next answer, once, from the file "reply": a JSON list of what it says, with { "ran": … } between. */
async function sayReply(sessionId, file) {
  const parts = JSON.parse(NodeFS.readFileSync(file, "utf8"));
  NodeFS.rmSync(file);
  for (const [at, part] of parts.entries()) {
    if (typeof part === "string") say(sessionId, part);
    else
      send({
        method: "session/update",
        params: {
          sessionId,
          update: {
            sessionUpdate: "tool_call",
            toolCallId: `ran-${Date.now()}-${at}`,
            title: part.ran,
            kind: "execute",
            status: "completed",
            content: [{ type: "content", content: { type: "text", text: "ok" } }],
          },
        },
      });
    await new Promise((done) => setTimeout(done, 150));
  }
}

for await (const line of NodeReadline.createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  if (method === "initialize")
    send({
      id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "made-up", version: "1.0.0" },
        agentCapabilities: { mcpCapabilities: { http: true, sse: false } },
        authMethods: [],
      },
    });
  else if (method === "session/new") {
    const sessionId = `made-up-${process.pid}-${++sessions}`;
    servers.set(sessionId, params?.mcpServers ?? []);
    send({ id, result: { sessionId, configOptions: [model] } });
  } else if (method === "session/set_config_option")
    send({ id, result: { configOptions: [model] } });
  else if (method === "session/prompt") {
    const text = (params?.prompt ?? []).map((part) => part?.text ?? "").join("\n");
    const [, tool, args] =
      [...text.matchAll(/\buse (t3_\w+|request_secret) (\{.*\})/g)].at(-1) ?? [];
    const own = (servers.get(params.sessionId) ?? []).find((server) => server.name === "t3-code");
    // The instructions and an earlier turn can hold the same words, so only the newest line counts.
    const woke = text.search(
      /\[(?:Secret saved|Secret declined|Access pressed) · [^\n]+ · turn-item:[^\n]*(?![^]*\[(?:Secret saved|Secret declined|Access pressed) · [^\n]+ · turn-item:)/,
    );
    if (own && woke > text.lastIndexOf(`use ${tool}`))
      say(
        params.sessionId,
        await (
          NodeFS.existsSync(NodePath.join(home, "hold")) &&
            !text.slice(woke).startsWith("[Secret declined")
            ? workOn
            : spendAndClose
        )(own, text.slice(woke)).catch((error) => `COULD NOT USE IT ${error}`),
      );
    else if (NodeFS.existsSync(NodePath.join(home, "reply")))
      await sayReply(params.sessionId, NodePath.join(home, "reply"));
    else if (!tool) say(params.sessionId, "Hello from the made-up agent.");
    else if (!own) say(params.sessionId, "TOOL REFUSED T3 Code gave this agent no tools");
    else
      say(
        params.sessionId,
        await callT3Tool(own, tool, JSON.parse(args)).catch((error) => `TOOL REFUSED ${error}`),
      );
    // "linger" keeps the turn going, for a look at a card while its agent is at work.
    while (NodeFS.existsSync(NodePath.join(home, "linger")))
      await new Promise((done) => setTimeout(done, 100));
    send({ id, result: { stopReason: "end_turn" } });
  } else send({ id, error: { code: -32601, message: "Method not found" } });
}
