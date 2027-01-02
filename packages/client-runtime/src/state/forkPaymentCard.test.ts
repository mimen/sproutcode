import type { ForkTask } from "@t3tools/contracts/forkTasks";
import { expect, it } from "vite-plus/test";

import { readForkPayment } from "./forkPaymentCard.ts";
import { forkTaskRequest } from "./forkTaskAnswer.ts";

const words = {
  question: "",
  off: "If something's off",
  done: "",
  handBack: "Scout should do it",
  drop: "I won't do it",
};
const paying = (payeeDetails: string, more: Partial<ForkTask> = {}) =>
  ({
    id: "pay",
    state: "ready",
    createdAt: "2027-01-01T00:00:00Z",
    payment: { payee: "Halyard Sound", amount: "1250", method: "Zelle", payeeDetails },
    outcomes: [
      { label: "Paid it" },
      { label: "Ask Dana to confirm it", confirms: payeeDetails === "changed" },
      { label: "The amount is wrong", confirms: false },
    ],
    ...more,
  }) as unknown as ForkTask;
const leads = (task: ForkTask) => readForkPayment(task)!.leads;

it("leads to paying only where the money goes to a place that was not changed", () => {
  expect(leads(paying("known"))).toBe("paid");
  expect(leads(paying("new"))).toBe("paid");
  expect(leads(paying("changed"))).toBe("asks");
  expect(leads(paying("moved"))).toBe(null);
  expect(leads(paying("known", { state: "preparing" }))).toBe(null);
  expect(readForkPayment(paying("changed"))).toMatchObject({
    care: "changed",
    paid: { type: "done", outcome: "Paid it" },
    asks: { action: { type: "done", outcome: "Ask Dana to confirm it" } },
  });
  // Without outcomes the server takes no name for how it turned out.
  expect(readForkPayment(paying("known", { outcomes: undefined }))!.paid).toEqual({ type: "done" });
});

it("leaves paying, asking and what no bot can do out of the answers", () => {
  const labels = (task: ForkTask) =>
    forkTaskRequest(task, words).question.options.map(({ label }) => label);
  expect(labels(paying("changed"))).toEqual(["The amount is wrong", "I won't do it"]);
  expect(labels(paying("known"))).toEqual([
    "Ask Dana to confirm it",
    "The amount is wrong",
    "I won't do it",
  ]);
});

it("names a page by its address, and opens none that hides it", () => {
  const opens = (url: string) =>
    readForkPayment(paying("known", { links: [{ label: "Zelle", url }] }))!.opens;
  expect(opens("https://checkout.stripe.com/pay/1")).toMatchObject({
    domain: "checkout.stripe.com",
  });
  expect(opens("http://checkout.stripe.com/pay/1")).toBe("unsafe");
  // The first "a" is Cyrillic, which looks the same and leads to somebody else.
  const fake = "https://p\u0430ypal.com/pay";
  expect(opens(fake)).toBe("unsafe");
  expect(leads(paying("known", { links: [{ label: "PayPal", url: fake }] }))).toBe(null);
});
