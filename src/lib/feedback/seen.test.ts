import { expect, it, vi } from "vitest";
import { isRead, onRead, repliesCounted, repliesRead } from "./seen";

it("a header that starts listening late still knows; a fresh count starts again", () => {
  repliesRead();
  const heard = vi.fn();
  const stop = onRead(heard);
  expect(isRead()).toBe(true);
  repliesCounted();
  expect(isRead()).toBe(false);
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
  repliesRead();
  expect(heard).toHaveBeenCalledTimes(1);
});
