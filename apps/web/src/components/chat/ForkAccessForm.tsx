import { type ComponentProps, type KeyboardEvent, type MouseEvent, type Ref, use } from "react";

import { AccessOnComposer } from "./ForkAccessSurface";

const isLeftOut = (button: HTMLButtonElement | null) => button === null || button.disabled;
const submitOf = (target: EventTarget) =>
  target instanceof Element ? target.closest<HTMLButtonElement>("button[type=submit]") : null;
const isEnterInField = (event: KeyboardEvent) =>
  event.key === "Enter" &&
  !event.nativeEvent.isComposing &&
  event.target instanceof HTMLInputElement;

/**
 * The form around something secret. The composer is a form itself, and a browser never tells a form
 * inside another one that it was submitted: it loads the page again, and what was typed is gone. So
 * there it is a plain element, which Enter and its button submit as they would a form.
 */
export function AccessForm({
  onSubmit,
  ref,
  ...props
}: Omit<ComponentProps<"form">, "onSubmit" | "ref"> & {
  readonly ref?: Ref<HTMLElement>;
  readonly onSubmit: (event: { readonly preventDefault: () => void }) => void;
}) {
  if (!use(AccessOnComposer))
    return <form {...props} ref={ref as Ref<HTMLFormElement>} onSubmit={onSubmit} />;
  const { className, children, onClick, ...data } = props;
  return (
    <div
      {...(data as ComponentProps<"div">)}
      ref={ref as Ref<HTMLDivElement>}
      className={className}
      onClick={(event) => {
        onClick?.(event as unknown as MouseEvent<HTMLFormElement>);
        if (!isLeftOut(submitOf(event.target))) onSubmit(event);
      }}
      onKeyDown={(event) => {
        if (!isEnterInField(event)) return;
        event.preventDefault();
        if (!isLeftOut(event.currentTarget.querySelector("button[type=submit]"))) onSubmit(event);
      }}
    >
      {children}
    </div>
  );
}

/** Keeps everything in it from submitting the composer, which would send what the reply box holds. */
export function KeepFromComposer(props: Omit<ComponentProps<"div">, "onClick" | "onKeyDown">) {
  return (
    <div
      {...props}
      onClick={(event) => submitOf(event.target) && event.preventDefault()}
      onKeyDown={(event) => isEnterInField(event) && event.preventDefault()}
    />
  );
}
