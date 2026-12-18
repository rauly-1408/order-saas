import { expect, it, vi } from "vitest";
import { afterCommit } from "./afterCommit";

it("cancels the stale start when React remounts an effect", async () => {
  const start = vi.fn();
  const cancel = afterCommit(start);
  cancel();
  afterCommit(start);
  expect(start).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(start).toHaveBeenCalledTimes(1);
});

it("does not start a request after unmount", async () => {
  const start = vi.fn();
  afterCommit(start)();
  await Promise.resolve();
  expect(start).not.toHaveBeenCalled();
});
