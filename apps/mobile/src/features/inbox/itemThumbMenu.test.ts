import { mSource } from "gt-react-native";
import { expect, it } from "vite-plus/test";

import { itemThumbMenu } from "./itemThumbMenu";

const menuOf = (given: Parameters<typeof itemThumbMenu>[0]["given"]) =>
  itemThumbMenu({
    reasons: [{ value: "Not worth asking", label: "Not worth asking" }],
    given,
    disabled: false,
    onGive: () => {},
    onWords: () => {},
    m: mSource,
  });

it("names what was given once, over its reasons", () => {
  const menu = menuOf({ rating: "less", reason: "Not worth asking" });
  expect(menu.title).toBe("Less like this");
  expect(menu.items.map(({ title }) => title)).toEqual([undefined, "Undo"]);
});

it("gives both choices their thumb", () => {
  expect(menuOf(undefined).items.map(({ title, icon }) => [title, icon])).toEqual([
    ["More like this", "hand.thumbsup"],
    ["Less like this", "hand.thumbsdown"],
  ]);
});
