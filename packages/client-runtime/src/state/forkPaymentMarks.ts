/**
 * Fork: the marks of services people are paid through, and which one a bot's own words name. Web and
 * phone draw from here. Each mark belongs to its company and only says how someone is paid.
 */
export interface ForkPaymentMark {
  /** As the company writes it. */
  readonly name: string;
  readonly viewBox: readonly [x: number, y: number, width: number, height: number];
  readonly paths: readonly { readonly fill: string; readonly d: string }[];
  /** On a dark page: every path in this color, or on a white tile. As it is where neither is set. */
  readonly onDark?: string;
  /** It spells the name, which then does not stand beside it again. */
  readonly isName?: true;
}

const MARKS = {
  // paypalobjects.com/paypal-ui/logos/svg/venmo-color.svg. venmo.com/about/brand asks for the
  // wordmark, blue on light and white on dark, and never the "V" in its place.
  venmo: {
    name: "Venmo",
    viewBox: [0, 0, 236, 48],
    paths: [
      {
        fill: "#008CFF",
        d: "M26.5 4.8c.8 1.8 1.4 4 1.4 7.2 0 5.8-4.1 14.4-7.5 19.9L16.8 3 2 4.4 8.8 45h16.9c7.5-9.8 16.6-23.7 16.6-34.4 0-3.3-.7-6-2.3-8.6L26.5 4.8zm54.2 8.8c0-6.6-4.8-11.4-13.3-11.4-15.5 0-23 13.4-23 26.1C44.4 38 49 45.8 62 45.8c5.1 0 10.3-1.1 13.7-2.7l1.8-12.2c-4.8 2.5-8.5 3.4-12.3 3.4-3.6 0-6.2-1.9-6.2-6.7 7.9-.1 21.7-3.3 21.7-14zm-21.4 6.3c.4-4.7 3.9-8 6.7-8 1.6 0 2.9.9 2.9 2.8 0 4-6.9 5.2-9.6 5.2zm54.3-17.7c-5.5 0-9.4 2.1-12.4 4.1l-.2-3.4H88.4L81.8 45h14.5l4.7-29.5c1.3-.7 3.1-1.5 5-1.5 1.4 0 2.6.4 2.6 2.3 0 .8-.2 2.2-.3 2.9L104.2 45h14.4l4.4-28.2c.3-1.5.5-3.7.5-5.3 0-5.6-2.6-9.3-9.9-9.3zm66.2 0c-5.3 0-9.3 1.6-13.4 4.6-1.5-2.7-4.5-4.6-9.1-4.8-5.2 0-9.1 2.1-12 4.2l-.4-3.5h-12.4l-6.6 42.1h14.5l4.6-29.5c1.3-.7 3.1-1.5 5-1.5 1.4 0 2.6.5 2.6 2.6 0 .5-.1 1.4-.2 2.1l-4.1 26.4h14.4l4.6-29.5c1.3-.7 3.1-1.5 4.9-1.5 1.4 0 2.6.5 2.6 2.6 0 .5-.1 1.4-.2 2.1L170.5 45h14.4l4.4-28.1c.3-1.5.5-3.7.5-5.3 0-5.6-2.6-9.4-10-9.4zm37 0c-16.2 0-23.2 12.4-23.2 25.7 0 10.1 4 18.1 16.3 18.1 16.6 0 23.5-13.6 23.5-26.7 0-9.9-4.4-17.1-16.6-17.1zm-4.9 32.5c-2.5 0-3.6-2.4-3.6-6.3 0-5.1 1.2-15.2 6.9-15.2 2.6 0 3.4 2.4 3.4 5.8 0 5.2-1.3 15.8-6.7 15.7z",
      },
    ],
    onDark: "#FFFFFF",
    isName: true,
  },
  // paypalobjects.com/paypal-ui/logos/svg/paypal-mark-color.svg
  paypal: {
    name: "PayPal",
    viewBox: [3, 1, 46, 49],
    paths: [
      {
        fill: "#002991",
        d: "M38.914 13.35c0 5.574-5.144 12.15-12.927 12.15H18.49l-.368 2.322L16.373 39H7.056l5.605-36h15.095c5.083 0 9.082 2.833 10.555 6.77a9.687 9.687 0 0 1 .603 3.58z",
      },
      {
        fill: "#60CDFF",
        d: "M44.284 23.7A12.894 12.894 0 0 1 31.53 34.5h-5.206L24.157 48H14.89l1.483-9 1.75-11.178.367-2.322h7.497c7.773 0 12.927-6.576 12.927-12.15 3.825 1.974 6.055 5.963 5.37 10.35z",
      },
      {
        fill: "#008CFF",
        d: "M38.914 13.35C37.31 12.511 35.365 12 33.248 12h-12.64L18.49 25.5h7.497c7.773 0 12.927-6.576 12.927-12.15z",
      },
    ],
    onDark: "tile",
  },
  // The rest: simple-icons 16.42.0, CC0-1.0 for the drawings, not the marks. From zellepay.com.
  zelle: {
    name: "Zelle",
    viewBox: [0, 0, 24, 24],
    paths: [
      {
        fill: "#6D1ED4",
        d: "M13.559 24h-2.841a.483.483 0 0 1-.483-.483v-2.765H5.638a.667.667 0 0 1-.666-.666v-2.234a.67.67 0 0 1 .142-.412l8.139-10.382h-7.25a.667.667 0 0 1-.667-.667V3.914c0-.367.299-.666.666-.666h4.23V.483c0-.266.217-.483.483-.483h2.841c.266 0 .483.217.483.483v2.765h4.323c.367 0 .666.299.666.666v2.137a.67.67 0 0 1-.141.41l-8.19 10.481h7.665c.367 0 .666.299.666.666v2.477a.667.667 0 0 1-.666.667h-4.32v2.765a.483.483 0 0 1-.483.483Z",
      },
    ],
    onDark: "tile",
  },
  // From cash.app/press.
  "cash app": {
    name: "Cash App",
    viewBox: [0, 0, 24, 24],
    paths: [
      // The dollar sign is cut out of the green, and is white on any page.
      { fill: "#FFFFFF", d: "M4 3h16v18H4z" },
      {
        fill: "#00C244",
        d: "M23.59 3.475a5.1 5.1 0 00-3.05-3.05c-1.31-.42-2.5-.42-4.92-.42H8.36c-2.4 0-3.61 0-4.9.4a5.1 5.1 0 00-3.05 3.06C0 4.765 0 5.965 0 8.365v7.27c0 2.41 0 3.6.4 4.9a5.1 5.1 0 003.05 3.05c1.3.41 2.5.41 4.9.41h7.28c2.41 0 3.61 0 4.9-.4a5.1 5.1 0 003.06-3.06c.41-1.3.41-2.5.41-4.9v-7.25c0-2.41 0-3.61-.41-4.91zm-6.17 4.63l-.93.93a.5.5 0 01-.67.01 5 5 0 00-3.22-1.18c-.97 0-1.94.32-1.94 1.21 0 .9 1.04 1.2 2.24 1.65 2.1.7 3.84 1.58 3.84 3.64 0 2.24-1.74 3.78-4.58 3.95l-.26 1.2a.49.49 0 01-.48.39H9.63l-.09-.01a.5.5 0 01-.38-.59l.28-1.27a6.54 6.54 0 01-2.88-1.57v-.01a.48.48 0 010-.68l1-.97a.49.49 0 01.67 0c.91.86 2.13 1.34 3.39 1.32 1.3 0 2.17-.55 2.17-1.42 0-.87-.88-1.1-2.54-1.72-1.76-.63-3.43-1.52-3.43-3.6 0-2.42 2.01-3.6 4.39-3.71l.25-1.23a.48.48 0 01.48-.38h1.78l.1.01c.26.06.43.31.37.57l-.27 1.37c.9.3 1.75.77 2.48 1.39l.02.02c.19.2.19.5 0 .68z",
      },
    ],
  },
  // From wise.design/foundations/logo.
  wise: {
    name: "Wise",
    viewBox: [0, 0, 24, 24],
    paths: [
      {
        fill: "#163300",
        d: "M6.488 7.469 0 15.05h11.585l1.301-3.576H7.922l3.033-3.507.01-.092L8.993 4.48h8.873l-6.878 18.925h4.706L24 .595H2.543l3.945 6.874Z",
      },
    ],
    onDark: "#9FE870",
  },
  // From stripe.com/newsroom/information.
  stripe: {
    name: "Stripe",
    viewBox: [0, 0, 24, 24],
    paths: [
      {
        fill: "#635BFF",
        d: "M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z",
      },
    ],
  },
} satisfies Readonly<Record<string, ForkPaymentMark>>;

const WORDS: ReadonlyArray<readonly [keyof typeof MARKS, RegExp]> = [
  ["venmo", /\bvenmo\b/i],
  ["paypal", /\bpay\s?pal\b/i],
  ["zelle", /\bzelle\b/i],
  ["cash app", /\bcash\s?app\b/i],
  ["wise", /\bwise\b/i],
  ["stripe", /\bstripe\b/i],
];
/** "not Zelle" and "instead of Venmo" name what it is not. */
const TURNED_DOWN = /\b(?:not|no|never|without|instead of|except|don['’]t)\b/i;
const LINK = /\blink\b|\bpay(?:able)? online\b/i;
const CHECK = /\b(?:check|cheque)\b/i;
/** Apple Cash has no mark of its own, and Apple keeps the Apple Pay mark for Apple Pay. */
const CARD = /\b(?:card|visa|mastercard|amex|apple (?:cash|pay)|google pay)\b/i;
const BANK = /\b(?:ach|wire|bank|direct (?:deposit|debit)|transfer|sepa|eft|rtp)\b/i;

/** The mark of the one service these words name. None where they name two, or turn one down. */
function markNamed(said: string): ForkPaymentMark | null {
  const named = WORDS.filter(([, words]) => words.test(said));
  return named.length === 1 && !TURNED_DOWN.test(said) ? MARKS[named[0]![0]] : null;
}

/** Each service's own addresses, and any under them. */
const DOMAINS: Readonly<Record<string, keyof typeof MARKS>> = {
  "venmo.com": "venmo",
  "paypal.com": "paypal",
  "paypal.me": "paypal",
  "zelle.com": "zelle",
  "zellepay.com": "zelle",
  "cash.app": "cash app",
  "wise.com": "wise",
  "stripe.com": "stripe",
};

/**
 * Where a payment link really leads, and whose it is when the address says so beyond doubt. Null for
 * one that is not secure, or whose letters only look like another name.
 */
export function forkPaymentLink(
  address: string,
): { readonly domain: string; readonly mark: ForkPaymentMark | null } | null {
  if (!URL.canParse(address)) return null;
  const { protocol, host } = new URL(address);
  // Letters of another alphabet are written as "xn--" by now, which nobody can read as a name.
  if (protocol !== "https:" || !/^[a-z0-9.:-]+$/.test(host) || /(?:^|\.)xn--/.test(host))
    return null;
  const owner = Object.keys(DOMAINS).find((own) => host === own || host.endsWith(`.${own}`));
  return { domain: host.replace(/^www\./, ""), mark: owner ? MARKS[DOMAINS[owner]!] : null };
}

export type ForkPaymentIcon = ForkPaymentMark | "link" | "check" | "card" | "bank";

/**
 * What stands for a way to pay, or null for words that name none. With a link the address decides: a
 * service the bot names gets its mark only when the link leads there.
 */
export function forkPaymentIcon(method: string, link?: string): ForkPaymentIcon | null {
  const named = markNamed(method);
  const linked = link === undefined ? undefined : (forkPaymentLink(link)?.mark ?? "link");
  if (named) return linked === undefined || linked === named ? named : "link";
  if (LINK.test(method)) return linked ?? "link";
  if (CHECK.test(method)) return "check";
  if (CARD.test(method)) return "card";
  if (BANK.test(method)) return "bank";
  return linked ?? null;
}

/** A paper check as an outline, 24 wide and high. No icon set of the apps has one. */
export const FORK_CHECK_ICON = [
  "M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  "M6 10.5h7",
  "M6 14.5h3",
  "M13 14.5c.8-1.6 1.7-1.6 1.9 0 .1 1 .9 1 1.4 0 .4-.8 1-.8 1.7 0",
] as const;

/**
 * A mark and the words beside it. A mark that spells the name takes its place, so "Venmo, friends and
 * family" keeps only the rest. Null where nothing is left to say.
 */
export function forkPaymentWords(mark: ForkPaymentMark | null, said: string): string | null {
  if (!mark?.isName) return said.trim();
  const rest = said
    .replace(new RegExp(mark.name, "i"), "")
    .replace(/^[\s,:;·()-]+|[\s,:;·(-]+$/g, "")
    .replace(/\s+/g, " ");
  return rest || null;
}
