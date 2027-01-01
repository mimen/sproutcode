import { expect, it } from "vite-plus/test";

import { forkPaymentIcon, forkPaymentLink, forkPaymentWords } from "./forkPaymentMarks.ts";

const shown = (said: string, link?: string) => {
  const icon = forkPaymentIcon(said, link);
  return icon === null || typeof icon === "string" ? icon : icon.name;
};

it("finds the one service a bot's own words name, and never guesses", () => {
  expect(
    [
      "Zelle",
      "venmo",
      "Pay Pal, friends and family",
      "CashApp",
      "Wise transfer",
      "Stripe payout",
    ].map((said) => shown(said)),
  ).toEqual(["Zelle", "Venmo", "PayPal", "Cash App", "Wise", "Stripe"]);
  // Two of them, one turned down, words that only hold a name, and no way to pay at all.
  expect(
    ["Zelle or Venmo", "Wire, not Zelle", "Likewise by check", "GitHub"].map((said) => shown(said)),
  ).toEqual([null, "bank", "check", null]);
});

it("knows a bank, a check, a card and a link by their plain names", () => {
  expect(
    ["ACH", "ACH debit", "Wire", "Bank transfer", "Direct deposit"].map((said) => shown(said)),
  ).toEqual(Array.from({ length: 5 }, () => "bank"));
  expect(
    ["Check", "Cashier's check", "Credit card ending 4242", "Bank card", "Apple Cash"].map((said) =>
      shown(said),
    ),
  ).toEqual(["check", "check", "card", "card", "card"]);
  expect(shown("Payment link")).toBe("link");
});

it("believes the address of a link, not the name beside it", () => {
  const stripe = "https://checkout.stripe.com/c/pay/cs_1?x=paypal.com";
  expect(forkPaymentLink(stripe)?.domain).toBe("checkout.stripe.com");
  expect(shown("Payment link", stripe)).toBe("Stripe");
  expect(shown("PayPal", "https://www.paypal.com/invoice/p/1")).toBe("PayPal");
  for (const address of [
    "https://paypal.com.pay-now.example/1",
    "https://paypal.com@pay-now.example/1",
    "https://my-paypal.com/1",
  ]) {
    expect(shown("PayPal", address)).toBe("link");
    expect(forkPaymentLink(address)?.domain).not.toMatch(/^paypal\.com$/);
  }
  // Not secure, no address, and a Cyrillic letter that reads as an "a".
  expect(forkPaymentLink("http://paypal.com/1")).toBeNull();
  expect(forkPaymentLink("paypal.com")).toBeNull();
  expect(forkPaymentLink("https://p\u0430ypal.com/1")?.mark ?? null).toBeNull();
  expect(shown("Wire", "https://bank.example/invoice")).toBe("bank");
});

it("does not say a name twice beside a mark that spells it", () => {
  const words = (said: string) => {
    const icon = forkPaymentIcon(said);
    return forkPaymentWords(typeof icon === "string" ? null : icon, said);
  };
  expect(
    ["Venmo", "Venmo, friends and family", "venmo payout", "Zelle", "Wire"].map(words),
  ).toEqual([null, "friends and family", "payout", "Zelle", "Wire"]);
});
