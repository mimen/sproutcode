import {
  FORK_CHECK_ICON,
  type ForkPaymentMark,
  forkPaymentIcon,
  forkPaymentWords,
} from "@t3tools/client-runtime/state/fork-payment-marks";
import { CreditCardIcon, LandmarkIcon, LinkIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import {
  AnthropicIcon,
  AppleIcon,
  GitHubIcon,
  GoogleIcon,
  OpenAI,
  OpenRouterIcon,
  SlackIcon,
} from "../Icons";

const LOOK = { "aria-hidden": true, className: "size-4 shrink-0" } as const;
const MARKS: Readonly<Record<string, ReactNode>> = {
  google: <GoogleIcon {...LOOK} />,
  github: <GitHubIcon {...LOOK} />,
  apple: <AppleIcon {...LOOK} />,
  slack: <SlackIcon {...LOOK} />,
  openai: <OpenAI {...LOOK} />,
  anthropic: <AnthropicIcon {...LOOK} />,
  openrouter: <OpenRouterIcon {...LOOK} />,
};

/** How someone is paid, drawn as the company draws itself. One that spells its name is its name. */
function PaymentMark({ mark }: { mark: ForkPaymentMark }) {
  const { onDark, paths, viewBox } = mark;
  const isTiled = onDark === "tile";
  return (
    <svg
      viewBox={viewBox.join(" ")}
      {...(mark.isName ? { role: "img", "aria-label": mark.name } : { "aria-hidden": true })}
      className={cn(
        "shrink-0",
        mark.isName ? "h-3 w-auto" : "size-4",
        isTiled && "dark:rounded-xs dark:bg-white dark:p-px",
      )}
    >
      {paths.map(({ d, fill }) => (
        <path
          key={d}
          d={d}
          style={{ fill: onDark && !isTiled ? `light-dark(${fill}, ${onDark})` : fill }}
        />
      ))}
    </svg>
  );
}

/** The mark of a service a bot names first, as in "GitHub Actions". Any other name stands alone. */
function serviceMark(service: string): ReactNode {
  const name = service
    .trim()
    .split(/[^\p{L}\p{N}]/u, 1)[0]!
    .toLowerCase();
  return Object.hasOwn(MARKS, name) ? MARKS[name] : null;
}

const PLAIN = {
  link: <LinkIcon {...LOOK} />,
  card: <CreditCardIcon {...LOOK} />,
  bank: <LandmarkIcon {...LOOK} />,
  check: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...LOOK}
    >
      {FORK_CHECK_ICON.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  ),
};

/** How someone is paid, where a row has no room for the words. */
export function PaymentIcon({ method, link }: { method: string; link: string | undefined }) {
  const icon = forkPaymentIcon(method, link) ?? "bank";
  return (
    <span role="img" aria-label={method} className="flex shrink-0">
      {typeof icon === "string" ? PLAIN[icon] : <PaymentMark mark={icon} />}
    </span>
  );
}

/** A service in a bot's own words, with its mark where the app has the real one. */
export function InboxService({
  service,
  link,
  otherwise = null,
}: {
  service: string;
  /** Where it is paid, which decides whose mark it gets. */
  link?: string | undefined;
  /** What stands for words that name no way to pay. */
  otherwise?: "bank" | null;
}) {
  const icon = forkPaymentIcon(service, link) ?? otherwise;
  const mark = icon === null || typeof icon === "string" ? null : icon;
  const words = forkPaymentWords(mark, service);
  return (
    <span className="flex items-center gap-2 font-medium">
      {mark ? (
        <PaymentMark mark={mark} />
      ) : typeof icon === "string" ? (
        PLAIN[icon]
      ) : (
        serviceMark(service)
      )}
      {words && (
        <span dir="auto" className="min-w-0 wrap-anywhere">
          {words}
        </span>
      )}
    </span>
  );
}
