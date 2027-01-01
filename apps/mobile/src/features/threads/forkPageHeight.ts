import { htmlRenderHeightFollower } from "@t3tools/shared/htmlRender";
import { useState } from "react";

/** fork: inbox. A page a bot wrote, drawn as tall as it is, so the screen scrolls and not the page. */

const MESSAGE_TYPE = "t3-fork-page-height";

/** Until the page says how tall it is. Most fill a screen, and then nothing above them moves. */
const LOADING_HEIGHT = 640;

// The box of the page and not its scroll height, which is never less than the frame's.
export const FORK_PAGE_HEIGHT_SCRIPT = `(function(){var last;function report(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h===last)return;last=h;window.ReactNativeWebView.postMessage(JSON.stringify({type:${JSON.stringify(MESSAGE_TYPE)},height:h}));}report();if(window.ResizeObserver)new ResizeObserver(report).observe(document.documentElement);window.addEventListener("load",report);})();true;`;

export function readForkPageHeight(message: unknown): number | null {
  return typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === MESSAGE_TYPE &&
    "height" in message &&
    typeof message.height === "number" &&
    message.height > 0
    ? message.height
    : null;
}

export function useForkPageHeight(width: number) {
  const [follow] = useState(htmlRenderHeightFollower);
  const [height, setHeight] = useState(LOADING_HEIGHT);
  return { height, report: (reported: number) => follow(reported, width, setHeight) };
}
