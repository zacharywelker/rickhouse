import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { isValidElement, type ReactElement } from "react";
import { StatusSegments } from "../status-segments";

const noop = () => {};

/** The three buttons as elements, so a test can press them without a DOM. */
function buttons(props: Parameters<typeof StatusSegments>[0]) {
  const root = StatusSegments(props) as ReactElement<{ children: ReactElement<{ children?: unknown; onClick: () => void }>[] }>;
  return root.props.children.filter(isValidElement);
}

describe("StatusSegments", () => {
  it("renders Sealed, Open and Finished as buttons, marking only the current state", () => {
    const html = renderToStaticMarkup(<StatusSegments state="open" onSeal={noop} onOpen={noop} onFinish={noop} />);
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Open</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Sealed</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Finished</);
  });

  it("wires each button to its own callback", () => {
    const [onSeal, onOpen, onFinish] = [vi.fn(), vi.fn(), vi.fn()];
    for (const b of buttons({ state: "sealed", onSeal, onOpen, onFinish })) b.props.onClick();
    expect([onSeal, onOpen, onFinish].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("disables every button while busy", () => {
    const html = renderToStaticMarkup(<StatusSegments state="sealed" busy onSeal={noop} onOpen={noop} onFinish={noop} />);
    expect(html.match(/disabled=""/g)).toHaveLength(3);
  });

  it("reads Sealed and Open as off, and does nothing from them, on a finished bottle", () => {
    const [onSeal, onOpen, onFinish] = [vi.fn(), vi.fn(), vi.fn()];
    const html = renderToStaticMarkup(<StatusSegments state="finished" locked onSeal={onSeal} onOpen={onOpen} onFinish={onFinish} />);
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-disabled="true"[^>]*>Sealed</);
    expect(html).toMatch(/aria-disabled="true"[^>]*>Open</);
    expect(html).not.toMatch(/aria-disabled="true"[^>]*>Finished</);
    for (const b of buttons({ state: "finished", locked: true, onSeal, onOpen, onFinish })) b.props.onClick?.();
    expect([onSeal, onOpen, onFinish].map((f) => f.mock.calls.length)).toEqual([0, 0, 1]);
  });
});
