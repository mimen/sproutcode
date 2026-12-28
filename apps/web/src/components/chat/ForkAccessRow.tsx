// fork: access-card. A card in its thread. The row clips at its edges, so the border and the shadow
// need room inside it, and the card needs distance from the words above.
import type { ComponentProps } from "react";

import { ForkAccessCard } from "./ForkAccessCard";

export const ForkAccessRow = (props: ComponentProps<typeof ForkAccessCard>) => (
  <div className="pt-4 pr-px pb-6 pl-4">
    <ForkAccessCard {...props} />
  </div>
);
