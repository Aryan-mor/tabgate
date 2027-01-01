import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VIDEO_WAIT_MS } from "@packages/protocol/limits";
import { FlowProblem, readFailure } from "./flow-problem";
import { waitForVideo, type VideoView } from "./wait-for-video";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const start = (view: Partial<VideoView<string>>) => {
  const press = vi.fn(() => Promise.resolve());
  const askPerson = vi.fn();
  const result = waitForVideo({
    askPerson,
    keepInProject: () => Promise.resolve(),
    press,
    signal: new AbortController().signal,
    view: { finished: () => undefined, hasStarted: () => true, notes: () => [], ...view },
  }).catch((error: unknown) => error);
  return { askPerson, press, result };
};

describe("waiting for a video", () => {
  it("ends with the video, after one press", async () => {
    let looks = 0;
    const { press, result } = start({
      finished: () => {
        looks += 1;
        return looks > 3 ? "video" : undefined;
      },
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe("video");
    expect(press).toHaveBeenCalledOnce();
  });

  it("does not press again when Flow could not make it", async () => {
    const failure = new FlowProblem("failed", "Flow says: Failed");
    const { press, result } = start({
      finished: () => {
        throw failure;
      },
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe(failure);
    expect(press).toHaveBeenCalledOnce();
  });

  it("asks the person once when nothing shows a start, and gives up in time", async () => {
    const { askPerson, press, result } = start({
      hasStarted: () => false,
      notes: () => ["Something else"],
    });
    await vi.advanceTimersByTimeAsync(VIDEO_WAIT_MS + 5000);
    expect(await result).toMatchObject({ code: "timeout" });
    expect(await result).toHaveProperty("message", expect.stringContaining("Something else"));
    expect(press).toHaveBeenCalledOnce();
    expect(askPerson).toHaveBeenCalledOnce();
  });
});

describe("what Flow says", () => {
  it.each([
    ["This prompt might violate our policies about prominent people.", "policy"],
    ["You do not have enough credits.", "quota"],
    ["You've reached your daily limit", "quota"],
    ["Failed Something went wrong. You have not been charged.", "failed"],
    ["Moved to trash", undefined],
    ["Generating will use 10 credits", undefined],
  ])("%s is %s", (text, expected) => {
    expect(readFailure(text)).toBe(expected);
  });
});
