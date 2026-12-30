import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { SupportLineText } = await import("./support-line");

describe("Trouble signing in?", () => {
  it("shows the address as an email link", () => {
    const html = renderToStaticMarkup(<SupportLineText email="help@example.com" />);
    expect(html).toContain("Trouble signing in? Email");
    expect(html).toContain('href="mailto:help@example.com"');
  });
  it("shows nothing at all when no address is set", () => {
    expect(renderToStaticMarkup(<SupportLineText email={null} />)).toBe("");
  });
});
