// fork: agent-messages. A made-up thread whose agent talks to three others between the user's turns.
import { EnvironmentId, MessageId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeThread,
  installFakeEnvironment,
  PROJECT_ID,
  threadWithHistory,
} from "./fakeEnvironment";

const PHOTOS = { id: ProjectId.make("project-photos"), title: "photos" };
const printShop = ThreadId.make("print-shop-thread");
const photoEditor = ThreadId.make("photo-editor-thread");
const warehouse = ThreadId.make("warehouse-thread");

type UserMessage = Extract<OrchestrationV2TurnItem, { type: "user_message" }>;
type Said =
  | { readonly user: string; readonly id?: string }
  | { readonly from: "print" | "photos" | "warehouse"; readonly text: string; readonly id: string }
  | {
      readonly to: "print" | "photos";
      readonly text: string;
      readonly id: string;
      readonly failed?: true;
    }
  | { readonly reply: string }
  | { readonly ran: string };

const SENDERS = {
  print: { senderThreadId: printShop },
  photos: { senderThreadId: photoEditor },
  warehouse: {
    senderThreadId: warehouse,
    linkedSender: {
      environmentId: EnvironmentId.make("environment-warehouse"),
      threadId: warehouse,
      title: "Count the spring stock",
    },
  },
} as const;
const RECEIVERS = { print: printShop, photos: photoEditor };

export function agentThread(
  name: string,
  title: string,
  turns: ReadonlyArray<ReadonlyArray<Said>>,
): FakeThread {
  const blank = threadWithHistory(name, turns.length);
  const prompt = blank.items[0] as UserMessage;
  let minute = 0;
  const items = turns.flatMap((turn, index) =>
    turn.map((said): OrchestrationV2TurnItem => {
      minute += 1;
      const at = DateTime.makeUnsafe(Date.UTC(2026, 11, 30, 17, minute));
      const id = ("id" in said && said.id) || `${name}-item-${minute}`;
      const { type: _type, messageId: _messageId, ...rest } = prompt;
      const base = {
        ...rest,
        id: id as UserMessage["id"],
        runId: blank.runs[index]!.id,
        ordinal: minute,
        startedAt: at,
        completedAt: at,
        updatedAt: at,
      };
      const messageId = MessageId.make(`message-${id}`);
      if ("user" in said) return { ...base, type: "user_message", messageId, text: said.user };
      if ("from" in said)
        return {
          ...base,
          type: "user_message",
          messageId,
          text: said.text,
          createdBy: "agent",
          creationSource: "mcp",
          ...SENDERS[said.from],
        } as UserMessage;
      if ("reply" in said)
        return {
          ...base,
          type: "assistant_message",
          messageId,
          text: said.reply,
          streaming: false,
        };
      if ("ran" in said)
        return {
          ...base,
          type: "command_execution",
          input: said.ran,
          output: "done",
          exitCode: 0,
        } as OrchestrationV2TurnItem;
      const threadId = RECEIVERS[said.to];
      return {
        ...base,
        type: "dynamic_tool",
        status: said.failed ? "failed" : "completed",
        toolName: "mcp__t3-code__t3_thread_send",
        input: { threadId, message: said.text },
        output: said.failed ? { isError: true } : { threadId },
      } as OrchestrationV2TurnItem;
    }),
  );
  const runs = blank.runs.map((run) => {
    const start = items.find((item) => item.runId === run.id && item.type === "user_message");
    return start?.type === "user_message" ? { ...run, userMessageId: start.messageId } : run;
  });
  return { ...blank, title, items, runs };
}

export const CATALOG = agentThread("spring-catalog", "Spring catalog: send it to print", [
  [
    { user: "Get the spring catalog ready for the printer. 48 pages, same paper as last year." },
    { ran: "ls pages/" },
    {
      reply:
        "All 48 pages are in place, and the page order matches your outline.\n\nI asked the Print Shop for proofs on last year's paper. The cover still needs a photo.",
    },
  ],
  [
    {
      from: "print",
      id: "proofs-ready",
      text: "From the Print Shop: **Proofs are ready**, on the same 120 g paper as last year.\n\n- Pages 1 to 24 are clean.\n- Page 31 has a photo at 180 dpi, which prints soft. Please send one at 300 dpi.\n- The last slot this week is **Thursday 2 PM**. After that it is Monday.\n\nI hold the slot until you answer.",
    },
    { ran: "identify pages/31/photo.jpg" },
    {
      to: "print",
      id: "hold-slot",
      text: "Thanks. Keep Thursday 2 PM for us. I am getting page 31 again at 300 dpi and will send it today.",
    },
    { reply: "The Print Shop keeps Thursday 2 PM. Page 31 needs a sharper photo first." },
  ],
  [
    { user: "Is page 31 the one with the garden chairs?" },
    {
      to: "photos",
      id: "ask-photo",
      text: "Please export the garden chairs photo for page 31 again, at 300 dpi and 210 mm wide.",
    },
    {
      reply:
        "Yes, page 31 is the garden chairs. The original is large enough, so it only needs a new export, and I asked for one.",
    },
  ],
  [
    {
      from: "photos",
      id: "photo-done",
      text: "The garden chairs are exported at 300 dpi, 210 mm wide. I also lifted the shadows a little, because last year's print came out dark.",
    },
    { ran: "cp exports/chairs.jpg pages/31/photo.jpg" },
    {
      to: "photos",
      id: "photo-thanks",
      text: "It is on page 31 now and looks right. Nothing else is needed.",
    },
    {
      to: "print",
      id: "page-sent",
      text: "Page 31 is replaced. The whole file is ready to print.",
    },
    { reply: "Page 31 has the sharper photo, and the Print Shop has the final file." },
  ],
  [
    {
      user: "[Inbox reply · Choose the cover photo · v2 · fork:inbox:mcp:demo:0 · still open]\nWhich one prints better on matte paper?",
      id: "cover-reply",
    },
    {
      reply:
        "The orchard. Its colors stay bright on matte paper, while the blue in the lake photo turns gray.\n\nThe question is still open in your Inbox, so you can pick there or here.",
    },
  ],
  [
    {
      from: "warehouse",
      id: "stock-count",
      text: "The spring stock is counted. Two items on page 12 are sold out: the oak bench and the rain barrel.",
    },
    { reply: "I marked the oak bench and the rain barrel for you to decide." },
  ],
  [
    { user: "Take both off page 12 and use the orchard for the cover." },
    { ran: "node scripts/layout.js 12" },
    {
      reply:
        "Done. Page 12 now shows the remaining six items in two rows, and the orchard is on the cover.\n\n| Page | Change |\n| --- | --- |\n| Cover | Orchard photo |\n| 12 | Oak bench and rain barrel removed |\n| 31 | Garden chairs at 300 dpi |\n\nThe file goes to print on Thursday at 2 PM.",
    },
  ],
]);

const other = (id: ThreadId, title: string, forkShell: NonNullable<FakeThread["forkShell"]>) =>
  ({ id, title, runs: [], items: [], forkShell }) satisfies FakeThread;

/** The thread in an app where its two local agents can be read, one of them a bot. */
export function installCatalog(
  thread: FakeThread = CATALOG,
  options?: Parameters<typeof installFakeEnvironment>[1],
): Disposable & { readonly path: string } {
  const bots = answerRpc("fork.bots.list", (() =>
    Effect.succeed({
      bots: [
        {
          id: "print-shop",
          name: "Print Shop",
          icon: "printer",
          color: "#4073ff",
          path: "/bots/print-shop.md",
        },
      ],
      recommendations: [],
    })) as never);
  const environment = installFakeEnvironment(
    [
      thread,
      other(printShop, "Print Shop", { projectId: PROJECT_ID, botId: "print-shop" }),
      other(photoEditor, "Export the spring photos", { projectId: PHOTOS.id }),
    ],
    { acceptCommands: true, extraProjects: [PHOTOS], ...options },
  );
  return {
    path: `/${ENVIRONMENT_ID}/${thread.id}`,
    [Symbol.dispose]() {
      environment[Symbol.dispose]();
      bots[Symbol.dispose]();
    },
  };
}
