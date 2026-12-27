import { createContext, type ReactNode, useContext } from "react";

const WidthContext = createContext<number | null>(null);

/** Sizes the images of the forge markdown inside a card, which is narrower than the screen. */
export const ForkForgeWidth = WidthContext.Provider;

export const useForkForgeWidth = (screenWidth: number) => useContext(WidthContext) ?? screenWidth;

/** One cell of a table of images, which shares that width with the others in its row. */
export function ForkForgeCell(props: {
  readonly columns: number;
  readonly gap: number;
  readonly children: ReactNode;
}) {
  const { columns, gap, children } = props;
  const width = useContext(WidthContext);
  if (width === null) return children;
  return (
    <ForkForgeWidth value={Math.floor((width - gap * (columns - 1)) / columns)}>
      {children}
    </ForkForgeWidth>
  );
}
