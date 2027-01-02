/* oxlint-disable t3code/no-mock-soup-in-tests -- The day runs as it is. Made up are native parts Node cannot load, and a scroll view that is used again, as iOS does it. */
import { act, type ReactNode, type Ref, useEffect, useImperativeHandle, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

type Box = { readonly top?: number; readonly height?: number; readonly marginTop?: number };

vi.mock("react-native", () => ({
  View: (props: {
    readonly children?: ReactNode;
    readonly accessibilityLabel?: string;
    readonly style?: Box;
  }) => (
    <div
      aria-label={props.accessibilityLabel}
      data-top={props.style?.top}
      data-height={props.style?.height}
      data-shift={props.style?.marginTop}
    >
      {props.children}
    </div>
  ),
  /** Used before by another day: it stands where that one left it, whatever it is asked to start with. */
  ScrollView: (props: {
    readonly children?: ReactNode;
    readonly ref?: Ref<unknown>;
    readonly onLayout?: () => void;
    readonly onContentSizeChange?: () => void;
  }) => {
    const [offset, setOffset] = useState(0);
    useImperativeHandle(props.ref, () => ({
      scrollTo: ({ y }: { readonly y: number }) => setOffset(y),
    }));
    const { onLayout, onContentSizeChange } = props;
    useEffect(() => {
      onLayout?.();
      onContentSizeChange?.();
    }, []);
    return <section data-offset={offset}>{props.children}</section>;
  },
}));
vi.mock("react-native-gesture-handler", () => {
  const gesture: object = new Proxy({}, { get: () => () => gesture });
  return {
    Gesture: gesture,
    GestureDetector: (props: { readonly children?: ReactNode }) => props.children,
  };
});
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colors: {}, isDark: false, resolvedTheme: "light" }),
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: (props: { readonly children?: ReactNode }) => <span>{props.children}</span>,
}));

const { HOUR, InboxCalendarDays } = await import("./InboxCalendarDays");

const DAY = "2040-01-12";

it.each([
  ["a few hours", { from: 13, count: 5 }, HOUR],
  ["a clash, whose hours are lower", { from: 13, count: 5 }, 22],
  ["a full calendar", undefined, HOUR],
])("shows the events of %s where iOS has used its scroll view before", (_, hours, hourHeight) => {
  const home = document.createElement("div");
  const root = createRoot(home);
  onTestFinished(() => act(() => root.unmount()));
  act(() =>
    root.render(
      <InboxCalendarDays
        calendar={{
          minutes: 30,
          timeZone: "America/Los_Angeles",
          readAt: "2040-01-02T17:00:00.000Z",
          from: DAY,
          to: DAY,
          events: [
            { title: "Staff review", start: `${DAY}T15:00:00-08:00`, end: `${DAY}T16:00:00-08:00` },
          ],
          offers: [],
        }}
        days={[DAY]}
        windows={[]}
        {...(hours ? { hours, hourHeight } : { height: 462 })}
        selected={null}
        now={{ day: "2040-01-02", minutes: 540 }}
        words={{ locale: "en-US", hour12: true, m: String as never }}
        disabled
        width={360}
        onSelect={() => {}}
        onChange={() => {}}
        onDragging={() => {}}
      />,
    ),
  );
  const scrolled = home.querySelector<HTMLElement>("[data-offset]")?.dataset.offset;
  const shifted = home.querySelector<HTMLElement>("[data-shift]")?.dataset.shift;
  const top = scrolled === undefined ? -Number(shifted) : Number(scrolled);
  const tall = hours ? hours.count * hourHeight : 400;
  const inSight = [...home.querySelectorAll<HTMLElement>("[data-top]")].filter(
    ({ dataset }) =>
      Number(dataset.top) >= top && Number(dataset.top) + Number(dataset.height) <= top + tall,
  );
  expect(inSight.filter((one) => one.ariaLabel?.startsWith("Staff review"))).toHaveLength(1);
  expect(inSight.map(({ textContent }) => textContent)).toContain("3 PM");
});
