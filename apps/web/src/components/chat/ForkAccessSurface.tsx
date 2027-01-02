// fork: access-card. The one frame for everything an agent needs access for. It only draws.
import type { AccessIcon, AccessRow } from "@t3tools/client-runtime/fork-access-card";
import { accessTimeLeft } from "@t3tools/client-runtime/fork-access-card";
import { useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  Clock3Icon,
  CreditCardIcon,
  GlobeIcon,
  KeyRoundIcon,
  LaptopIcon,
  LoaderCircleIcon,
  ServerIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { type ComponentType, createContext, type ReactNode, use } from "react";

import { useNowSecond } from "../../hooks/useNowSecond";
import { cn } from "../../lib/utils";
import {
  AnthropicIcon,
  AppleIcon,
  GitHubIcon,
  GmailIcon,
  GoogleIcon,
  LinearIcon,
  MacAccessibilityIcon,
  MacScreenRecordingIcon,
  OnePasswordIcon,
  OpenAI,
  SlackIcon,
} from "../Icons";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { DRAFT_SHEET } from "./CommaClosedDraft";

const ICONS: Record<AccessIcon, ComponentType<{ className?: string }>> = {
  "1password": OnePasswordIcon,
  gmail: GmailIcon,
  google: GoogleIcon,
  github: GitHubIcon,
  slack: SlackIcon,
  linear: LinearIcon,
  openai: OpenAI,
  anthropic: AnthropicIcon,
  apple: AppleIcon,
  "screen-recording": MacScreenRecordingIcon,
  accessibility: MacAccessibilityIcon,
  terminal: SquareTerminalIcon,
  card: CreditCardIcon,
  computer: LaptopIcon,
  globe: GlobeIcon,
  key: KeyRoundIcon,
};

export function AccessLogo({
  icon,
  className,
}: {
  readonly icon: AccessIcon;
  readonly className: string;
}) {
  const Logo = ICONS[icon];
  return <Logo aria-hidden className={cn("shrink-0", className)} />;
}

/** Between two parts of the card. */
export const ACCESS_LINE = "border-t border-foreground/6 dark:border-white/8";
export const ACCESS_LABEL = "w-24 shrink-0 text-sm text-muted-foreground wrap-anywhere";

/** On the composer the panel around it is the card, and has its name. */
export const AccessOnComposer = createContext(false);

export function AccessFrame(props: {
  readonly icon: ReactNode;
  readonly name: string;
  readonly line?: ReactNode;
  /** An explanation wraps. An account stays on its line. */
  readonly longLine?: boolean;
  readonly where?: string | undefined;
  readonly link?: { readonly label: string; readonly href: string } | undefined;
  readonly children?: ReactNode;
  readonly error?: string | null | undefined;
  readonly errorId?: string;
  /** A row of its own, right above the buttons. */
  readonly above?: ReactNode;
  /** Snooze, on the left. */
  readonly start?: ReactNode;
  /** Decline and the one button, on the right. */
  readonly end: ReactNode;
  readonly beneath?: ReactNode;
  /** On a page, as wide as the other cards there and with their edge. */
  readonly page?: boolean | undefined;
}) {
  const isOnComposer = use(AccessOnComposer);
  return (
    <section
      data-access-card=""
      aria-label={props.name}
      className={cn("@container/access min-w-0", !props.page && !isOnComposer && "max-w-[36rem]")}
    >
      <div
        className={
          isOnComposer
            ? undefined
            : cn(props.page ? "rounded-2xl border bg-card shadow-xs" : DRAFT_SHEET, "overflow-clip")
        }
      >
        <header
          className={cn("flex items-center gap-3.5 px-4", isOnComposer ? "pt-1 pb-3" : "py-3.5")}
        >
          {props.icon}
          <div className="min-w-0 flex-1">
            <p dir="auto" className="truncate text-base leading-6 font-medium">
              {props.name}
            </p>
            {props.line ? (
              <div
                dir="auto"
                className={cn(
                  "text-sm leading-5 text-muted-foreground tabular-nums",
                  props.longLine ? "whitespace-pre-line wrap-anywhere" : "truncate",
                )}
              >
                {props.line}
              </div>
            ) : null}
          </div>
          {props.link ? (
            <span className="-mr-1.5 shrink-0">
              <Button
                size="sm"
                variant="ghost-muted"
                title={props.link.href}
                render={<a href={props.link.href} target="_blank" rel="noopener noreferrer" />}
              >
                {props.link.label}
                <ArrowUpRightIcon aria-hidden />
              </Button>
            </span>
          ) : null}
          {props.where ? (
            <span className="inline-flex max-w-2/5 shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
              <ServerIcon aria-hidden className="size-3.5 shrink-0" />
              <span dir="auto" className="truncate">
                {props.where}
              </span>
            </span>
          ) : null}
        </header>
        {props.children}
        {props.error ? (
          <p
            id={props.errorId}
            role="alert"
            className={cn(
              ACCESS_LINE,
              "flex items-start gap-2 px-4 py-3 text-sm leading-5 font-medium wrap-anywhere text-destructive-foreground",
            )}
          >
            <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">{props.error}</span>
          </p>
        ) : null}
        {props.above}
        <footer className={cn(ACCESS_LINE, "flex min-h-12 flex-wrap items-center gap-1 p-2")}>
          {props.start}
          <span className="flex-1" />
          {props.end}
        </footer>
      </div>
      {/* It tucks under the edge of a card, which there is none of on the composer. */}
      {isOnComposer && props.beneath ? (
        <div className="pt-3 pb-3">{props.beneath}</div>
      ) : (
        props.beneath
      )}
    </section>
  );
}

/** Stands where the button was while something else has to finish. */
export function AccessWaiting({ children }: { readonly children: ReactNode }) {
  return (
    <span
      role="status"
      className="inline-flex min-w-0 items-center gap-2 px-2 text-sm text-muted-foreground"
    >
      {/* Still, like the picture: a spinner that never stops repaints for as long as the card waits. */}
      <LoaderCircleIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}

function AccessTimeLeft({ expiresAt }: { readonly expiresAt: number }) {
  const gt = useGT();
  const time = accessTimeLeft(expiresAt, useNowSecond());
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums">
      <Clock3Icon aria-hidden className="size-3.5" />
      {gt`${{ time }} left`}
    </span>
  );
}

/** What a code or a prompt elsewhere is about, with the time it has. */
export function AccessShow(props: {
  readonly id?: string;
  readonly heading: string;
  readonly number?: string | undefined;
  readonly expiresAt?: number | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <div className={cn(ACCESS_LINE, "px-4 pt-3.5 pb-4")}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span id={props.id} dir="auto" className="min-w-0 font-medium wrap-anywhere">
          {props.heading}
        </span>
        {props.expiresAt === undefined ? null : <AccessTimeLeft expiresAt={props.expiresAt} />}
      </div>
      {props.number ? (
        <p className="mt-3 text-4xl font-medium tabular-nums select-text">{props.number}</p>
      ) : null}
      {props.children ? <div className="mt-3">{props.children}</div> : null}
    </div>
  );
}

export function AccessFact(props: {
  readonly row: AccessRow;
  readonly picked: string | undefined;
  readonly disabled: boolean;
  readonly onPick: (value: string) => void;
}) {
  const { row } = props;
  const options = row.options;
  const picked = options?.find(({ value }) => value === props.picked) ?? options?.[0];
  return (
    <div className={cn(ACCESS_LINE, "flex min-h-11 items-center gap-3 px-4 py-2 text-sm")}>
      <span className={ACCESS_LABEL}>{row.label}</span>
      {options && picked ? (
        <span className="-ml-2.5 min-w-0">
          <Menu>
            <MenuTrigger
              disabled={props.disabled}
              render={
                <Button
                  size="sm-multiline"
                  variant="ghost"
                  aria-label={`${row.label}: ${picked.label}`}
                />
              }
            >
              <span dir="auto" className="min-w-0 text-start wrap-anywhere">
                {picked.label}
              </span>
              <ChevronDownIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="start">
              <MenuRadioGroup
                value={picked.value}
                onValueChange={(value: string) => props.onPick(value)}
              >
                {options.map((option) => (
                  <MenuRadioItem key={option.value} value={option.value} closeOnClick>
                    {option.label}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        </span>
      ) : (
        <span dir="auto" className="min-w-0 flex-1 wrap-anywhere">
          {row.value}
        </span>
      )}
    </div>
  );
}
