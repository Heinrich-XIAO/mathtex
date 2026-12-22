import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { cloudTranscribe } = await import("./transcribe.server");

const wav = new Blob([new Uint8Array(44)], { type: "audio/wav" });
const KEYS = ["HACKCLUB_AI_KEY", "GROQ_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "STT_PROVIDERS"];

function stubFetch(byHost: Record<string, () => Response>) {
  const fetch = vi.fn(async (url: string) => byHost[new URL(url).host]());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("cloudTranscribe", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const k of KEYS) delete process.env[k];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("falls through to Cloudflare when Groq's free quota is spent", async () => {
    process.env.GROQ_API_KEY = "gsk\n";
    process.env.CLOUDFLARE_ACCOUNT_ID = " acct ";
    process.env.CLOUDFLARE_API_TOKEN = "cf";
    const fetch = stubFetch({
      "api.groq.com": () => new Response("rate limited", { status: 429 }),
      "api.cloudflare.com": () => Response.json({ result: { text: " x squared " }, success: true }),
    });
    expect(await cloudTranscribe(wav)).toMatchObject({ text: "x squared", source: "cloudflare" });
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([
      "https://api.groq.com/openai/v1/audio/transcriptions",
      "https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/openai/whisper-large-v3-turbo",
    ]);
  });

  it.each([
    ["words are used as they are", () => Response.json({ choices: [{ message: { content: "x squared" } }] }), { text: "x squared", source: "hackclub" }],
    ["NONE is checked by the next provider", () => Response.json({ choices: [{ message: { content: "NONE." } }] }), { text: "delete line two", source: "groq" }],
    ["a spent daily limit falls through", () => Response.json({ error: "limit" }, { status: 402 }), { text: "delete line two", source: "groq" }],
  ])("asks Hack Club first: %s", async (_name, hackclub, expected) => {
    process.env.HACKCLUB_AI_KEY = "sk-hc";
    process.env.GROQ_API_KEY = "gsk";
    stubFetch({ "ai.hackclub.com": hackclub, "api.groq.com": () => Response.json({ text: "delete line two" }) });
    expect(await cloudTranscribe(wav)).toMatchObject(expected);
  });

  it("returns null and calls nothing when no provider is configured", async () => {
    const fetch = stubFetch({});
    expect(await cloudTranscribe(wav)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("treats empty text as a miss and tries the next provider", async () => {
    process.env.GROQ_API_KEY = "gsk";
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.CLOUDFLARE_API_TOKEN = "cf";
    process.env.STT_PROVIDERS = "cloudflare, groq";
    stubFetch({
      "api.cloudflare.com": () => Response.json({ result: { text: "" } }),
      "api.groq.com": () => Response.json({ text: "dy dx" }),
    });
    expect(await cloudTranscribe(wav)).toMatchObject({ text: "dy dx", source: "groq" });
  });

  it("returns null when every provider comes back empty", async () => {
    process.env.GROQ_API_KEY = "gsk";
    stubFetch({ "api.groq.com": () => Response.json({ text: "  " }) });
    expect(await cloudTranscribe(wav)).toBeNull();
  });
});
