import { beforeEach, describe, expect, it, vi } from "vitest";
import { pressOnce } from "./press-once";

const click = vi.hoisted(() => vi.fn());
const candidates = vi.hoisted(() => vi.fn());
const learned = vi.hoisted(() => vi.fn());

vi.mock("../../../page/debugger-client", () => ({ clickElementWithDebugger: click }));
vi.mock("../find-button", () => ({ findGenerateCandidates: candidates }));
vi.mock("../press-button", () => ({
  flowGeneratePageState: () => "default",
  pressWithStrategies: learned,
}));

const press = (): Promise<void> =>
  pressOnce({ countStarts: () => 0, signal: new AbortController().signal });

beforeEach(() => {
  vi.resetAllMocks();
  candidates.mockReturnValue([{}]);
});

describe("the press for a video", () => {
  it("is not repeated when the click did not show", async () => {
    click.mockResolvedValue({ ok: true });
    await press();
    expect(click).toHaveBeenCalledOnce();
    expect(learned).not.toHaveBeenCalled();
  });

  it("is not repeated when input reached the page and the click still failed", async () => {
    click.mockResolvedValue({ ok: false, reason: "release failed", sentInput: true });
    await press();
    expect(click).toHaveBeenCalledOnce();
  });

  it("is tried another way when nothing reached the page", async () => {
    click.mockResolvedValueOnce({ ok: false, reason: "hidden" }).mockResolvedValue({ ok: true });
    await press();
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("only uses a learned click when there is no button", async () => {
    candidates.mockReturnValue([]);
    await press();
    expect(click).not.toHaveBeenCalled();
    expect(learned).toHaveBeenCalledWith(
      "Generate",
      [],
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });
});
