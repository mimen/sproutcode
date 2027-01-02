import { expect, it } from "vite-plus/test";

import { forkPayOptions, readForkAmount, readForkInboxPayment } from "./forkInboxPayment.ts";

const given = {
  payee: "Rae Finley",
  amount: "$1,675.00",
  currency: "usd",
  for: "Photo retouching",
  method: "PayPal",
  to: "rae@finley.example",
  payeeDetails: "changed",
  payeeNote: "The last three went by Zelle to (619) 555-0144.",
};
const payment = readForkInboxPayment(given);
if (typeof payment === "string") throw new Error(payment);
const offered = (...labels: string[]) =>
  forkPayOptions(
    payment,
    labels.map((label) => ({ label, description: "Said by the bot." })),
  )?.map(({ label }) => label);

it("has one answer that pays, last where the money goes somewhere new", () => {
  expect(payment.amount).toBe("1675.00");
  expect(offered("Yes, pay $1,675", "Pay by PayPal now", "Pay by Zelle as before")).toEqual([
    "Pay by Zelle as before",
    "Pay $1,675 now",
  ]);
  expect(offered()).toEqual(["Ask the payee first", "Pay $1,675 now"]);
  expect(offered("Pay half now ($837.50)")).toBeUndefined();
});

it("takes the address out of the way to pay", () => {
  const read = (method: string, to?: string) => readForkInboxPayment({ ...given, method, to });
  expect(read("PayPal to rae@finley.example")).toMatchObject({
    method: "PayPal",
    to: "rae@finley.example",
  });
  expect(read("Zelle ((619) 555-0144)", "Rae")).toMatchObject({ method: "Zelle", to: "Rae" });
});

it("keeps account numbers and addresses out of what the list shows", () => {
  for (const change of [
    { method: "Zelle 6195550144" },
    { method: "Venmo @rae" },
    { payee: "rae@finley.example" },
    { to: "4111 1111 1111 1111" },
  ])
    expect(typeof readForkInboxPayment({ ...given, ...change })).toBe("string");
});

it("reads one figure and nothing that only looks like one", () => {
  expect(["$1,850", "+200 USD", "12.5 hours", "-$40.50"].map(readForkAmount)).toEqual([
    "1850 USD",
    "+200 USD",
    "12.5 hours",
    "-40.50 USD",
  ]);
  expect(["$40 to $70", "about 200", ""].map(readForkAmount)).toEqual([null, null, null]);
});
