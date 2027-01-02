// fork: agent-messages. Messages between agents in the real app. Its host file fakes the connection.
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import "~/components/ChatView";
import { dispatchedCommands, threadWithHistory } from "../../test/fakeEnvironment";
import { installCatalog } from "../../test/forkAgentThread";
import { openApp } from "../../test/openApp";
import { setForkAgentFilter } from "./chat/forkAgentView";
import { isInboxSettling } from "./inbox/inboxClicks";

const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-timeline-row-id="${CSS.escape(id)}"]`);
const scroller = () => document.querySelector<HTMLElement>(".messages-timeline-scroll")!;
const kinds = (kind: string) =>
  document.querySelectorAll<HTMLElement>(`[data-timeline-row-kind="${kind}"]`);
const conversation = () => document.querySelector<HTMLElement>("[data-fork-agent-conversation]");
const tab = (name: string) => page.getByRole("button", { name, exact: true });
const isInView = (element: HTMLElement | null) => {
  if (!element) return false;
  const { top, bottom } = element.getBoundingClientRect();
  const view = scroller().getBoundingClientRect();
  return bottom > view.top && top < view.bottom;
};

/** The device's own choice, put back when the test ends. */
const startWith = (show: "everything" | "me"): Disposable => {
  setForkAgentFilter("", { show });
  return { [Symbol.dispose]: () => setForkAgentFilter("", { show: "everything" }) };
};

async function openCatalog(drawn = () => row("message-proofs-ready") !== null) {
  // Tall enough for the whole made-up thread, so that the list draws every row of it.
  await page.viewport(1440, 2400);
  const environment = installCatalog();
  const app = await openApp(environment.path);
  await vi.waitFor(() => expect(drawn()).toBe(true), 15_000);
  return {
    router: app.router,
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

it("draws what agents said as lines, and the filter keeps the user's part or the agents'", async () => {
  using _choice = startWith("everything");
  await using _app = await openCatalog();
  // Something opened by itself in the test before, and for a moment after that no click counts.
  await vi.waitFor(() => expect(isInboxSettling(window)).toBe(false));
  const line = row("message-proofs-ready")!;
  await vi.waitFor(() => expect(line.textContent).toContain("Print Shop"));
  expect(line.textContent).toContain("Proofs are ready, on the same 120 g paper");
  expect(line.textContent).not.toContain("I hold the slot");
  line.querySelector<HTMLElement>('[aria-label="Open message"]')!.click();
  await vi.waitFor(() => expect(line.textContent).toContain("I hold the slot until you answer."));
  // Sent ones leave the tool calls, and the one nobody here can read keeps its name.
  expect(row("fork-agent:hold-slot")!.textContent).toContain("Keep Thursday 2 PM for us");
  expect(row("message-stock-count")!.textContent).toContain("Count the spring stock");

  const reply = row("message-cover-reply")!;
  expect(reply.textContent).toContain("Choose the cover photo");
  expect(reply.textContent).toContain("Which one prints better on matte paper?");
  expect(reply.textContent).not.toContain("Inbox reply");

  await tab("Just me").click();
  await vi.waitFor(() => expect(kinds("fork-agent-message")).toHaveLength(0));
  expect(row("message-cover-reply")).not.toBeNull();
  const stretch = kinds("fork-agent-stretch")[0]!;
  expect(stretch.textContent).toContain("Print Shop");
  expect(stretch.textContent).toContain("2 messages");
  stretch.querySelector("button")!.click();
  await vi.waitFor(() => expect(row("message-proofs-ready")).not.toBeNull());
  await page.getByRole("button", { name: "Hide 2 messages" }).click();
  await vi.waitFor(() => expect(row("message-proofs-ready")).toBeNull());

  await tab("Agents").click();
  await expect
    .element(page.getByRole("menuitemradio", { name: /^All agents/ }))
    .toHaveTextContent("All agents7");
  await page.getByRole("menuitemradio", { name: /^Print Shop/ }).click();
  await vi.waitFor(() => expect(kinds("fork-agent-message")).toHaveLength(3));
  expect(kinds("message")).toHaveLength(0);
});

it("remembers Just me for other threads, where it changes nothing without agents", async () => {
  using _choice = startWith("me");
  {
    await using _app = await openCatalog(() => kinds("fork-agent-stretch").length > 0);
    expect(tab("Just me").element().getAttribute("aria-pressed")).toBe("true");
  }
  const plain = threadWithHistory("only-the-user", 2);
  using environment = installCatalog(plain);
  await using _app = await openApp(environment.path);
  await vi.waitFor(() => expect(kinds("message")).toHaveLength(4), 15_000);
  expect(document.querySelector("[data-fork-agent-filter]")).toBeNull();
});

it("shows the user's own message when they send it from Agents", async () => {
  await using _app = await openCatalog();
  await tab("Agents").click();
  await page.getByRole("menuitemradio", { name: /^All agents/ }).click();
  await vi.waitFor(() => expect(kinds("message")).toHaveLength(0));
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("And the index?");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(dispatchedCommands()).not.toHaveLength(0));
  await vi.waitFor(() => expect(tab("Everything").element().ariaPressed).toBe("true"));
});

it("opens the exchange with one agent and comes back by Escape, Back and a message", async () => {
  using _choice = startWith("everything");
  await using app = await openCatalog();
  const openPrintShop = async () => {
    row("fork-agent:page-sent")!.querySelector<HTMLElement>("button")!.click();
    await vi.waitFor(() => expect(conversation()).not.toBeNull());
  };
  await openPrintShop();
  expect(conversation()!.querySelectorAll("[data-fork-conversation-message]")).toHaveLength(3);
  expect(conversation()!.textContent).not.toContain("garden chairs");
  const editor = page.getByTestId("composer-editor").element();
  expect(editor.closest("[inert]")).not.toBeNull();
  await userEvent.keyboard("lost");
  expect(editor.textContent).not.toContain("lost");

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(conversation()).toBeNull());
  expect(editor.closest("[inert]")).toBeNull();

  await openPrintShop();
  app.router.history.back();
  await vi.waitFor(() => expect(conversation()).toBeNull());
  app.router.history.forward();
  await vi.waitFor(() => expect(conversation()).not.toBeNull());
  await page.getByRole("button", { name: "Back to the thread" }).click();
  await vi.waitFor(() => expect(conversation()).toBeNull());

  // Just me leaves the message out, so its stretch opens.
  await tab("Just me").click();
  kinds("fork-agent-stretch")[2]!.querySelector("button")!.click();
  await vi.waitFor(() => expect(row("fork-agent:page-sent")).not.toBeNull());
  await openPrintShop();
  // Small enough that the message is far above the end the thread is at.
  await page.viewport(1440, 600);
  await page.getByRole("button", { name: "Show in thread" }).first().click();
  await vi.waitFor(() => expect(conversation()).toBeNull());
  await vi.waitFor(() => expect(isInView(row("message-proofs-ready"))).toBe(true), 5_000);
  expect(tab("Just me").element().ariaPressed).toBe("true");

  await openPrintShop();
  await page.getByRole("button", { name: "Open thread" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("print-shop-thread"));
  expect(conversation()).toBeNull();
});
