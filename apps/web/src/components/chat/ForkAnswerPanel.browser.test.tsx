import "~/index.css";

import type { ComponentProps } from "react";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { ComposerBanner } from "./ComposerBanner";
import { ComposerBannerStack } from "./ComposerBannerStack";
import { ForkAnswerPanel } from "./ForkAnswerPanel";

const nothingOpen = { current: null, request: null, isBlocked: false, answers: {} };

it("leaves a notice above the composer in full view when no request is open", async () => {
  await render(
    <div style={{ width: 600, paddingTop: 100 }}>
      <ComposerBanner.Dock>
        <ComposerBanner.Column>
          <ComposerBannerStack
            items={[{ id: "limit", variant: "warning", icon: null, title: "Usage limit reached" }]}
          />
          <ForkAnswerPanel
            questions={
              nothingOpen as unknown as ComponentProps<typeof ForkAnswerPanel>["questions"]
            }
          />
        </ComposerBanner.Column>
      </ComposerBanner.Dock>
      <div data-testid="composer" style={{ height: 80 }} />
    </div>,
  );
  const row = document.querySelector("[data-composer-banner-row]")!.getBoundingClientRect();
  const composer = document.querySelector("[data-testid=composer]")!.getBoundingClientRect();
  expect(row.height).toBeGreaterThan(0);
  expect(row.bottom).toBeLessThanOrEqual(composer.top);
});
