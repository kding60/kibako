import type { CoverSpec, LinkPreviewView } from "@core/domain";
import { fixtures, recipesPack } from "@core/packs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Provenance } from "@/components/app/provenance";
import { BlockRenderer, blockHasContent } from "@/components/views/blocks";
import { LinkPreviewBlock } from "@/components/views/blocks/link-preview";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { coverFace } from "@/lib/view-utils/card";
import { actorLabel } from "@/lib/view-utils/revisions";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const NOW = new Date("2026-12-08T12:00:00Z");
const URL_ = "https://www.seriouseats.com/pad-thai-recipe";
const block = { type: "link_preview" as const, title: "Source", field: "data.source_url" };

function view(over: Partial<LinkPreviewView> = {}): LinkPreviewView {
  return {
    url: URL_,
    host: "seriouseats.com",
    status: "ready",
    title: "Pad Thai, the Weeknight Way",
    siteName: "Serious Eats",
    description: "Tamarind, fish sauce and palm sugar, balanced in one pan.",
    thumbnailMediaId: null,
    photoNote: null,
    fetchedAt: new Date("2026-12-06T09:00:00Z"),
    refreshable: true,
    ...over,
  };
}

afterEach(() => {
  router.refresh.mockReset();
  vi.useRealTimers();
});

describe("link preview block (spec 08 §6)", () => {
  it("a stored preview is a card: site, title, description; one link to the page, opening in a new tab", () => {
    render(<LinkPreviewBlock block={block} data={{ source_url: URL_ }} preview={view()} now={NOW} />);
    expect(screen.getByRole("region", { name: "Source" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Pad Thai, the Weeknight Way/ });
    expect(link).toHaveAttribute("href", URL_);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
    expect(link).toHaveTextContent("Serious Eats");
    expect(link).toHaveTextContent("Tamarind, fish sauce and palm sugar");
    expect(link).toHaveTextContent("(opens in a new tab)");
    expect(link.querySelector("img")).toBeNull();
    expect(screen.getByText("Preview from Dec 6")).toBeInTheDocument();
  });

  it("preview text is only ever text: markup in it is shown, never parsed", () => {
    const { container } = render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ title: '<img src=x onerror="alert(1)">Pad Thai', siteName: null })}
        now={NOW}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText('<img src=x onerror="alert(1)">Pad Thai')).toBeInTheDocument();
    // No site name: the host stands in.
    expect(screen.getByText("seriouseats.com")).toBeInTheDocument();
  });

  it("no thumbnail on the record page: the photo from the link is already the big photo above", () => {
    const { container } = render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ thumbnailMediaId: "0b9d7d3e-6b8f-4f0e-9f59-2d5f0e3c9a11" })}
        now={NOW}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
  });

  it("no metadata: a tidy plain link (host, then the path), never a broken card", () => {
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ status: "failed", title: null, siteName: null, description: null, fetchedAt: null })}
        refresh={vi.fn()}
        now={NOW}
      />,
    );
    const link = screen.getByRole("link", { name: /seriouseats\.com/ });
    expect(link).toHaveTextContent("seriouseats.com/pad-thai-recipe");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByText(/Preview from/)).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh preview" })).toBeInTheDocument();
  });

  it("a stored preview of an older link is never shown for the current one", () => {
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: "https://example.org/other" }}
        preview={view()}
        now={NOW}
      />,
    );
    expect(screen.queryByText("Pad Thai, the Weeknight Way")).toBeNull();
    expect(screen.getByRole("link", { name: /example\.org/ })).toBeInTheDocument();
  });

  it("without a link, or with an unsafe one, it renders nothing", () => {
    const { container } = render(
      <>
        <LinkPreviewBlock block={block} data={{}} preview={null} now={NOW} />
        <LinkPreviewBlock block={block} data={{ source_url: "javascript:alert(1)" }} now={NOW} />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(blockHasContent(block, {})).toBe(false);
    expect(blockHasContent(block, { source_url: URL_ })).toBe(true);
  });

  it("quota full: a quiet note says why the photo was not added and links to Storage", () => {
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ photoNote: "quota_full" })}
        now={NOW}
      />,
    );
    expect(screen.getByText(/Its photo wasn't added: your photo storage is full/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings → Storage" })).toHaveAttribute(
      "href",
      "/settings#storage",
    );
  });

  it("archived (not refreshable): the link and its date, no Refresh button", () => {
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ refreshable: false })}
        refresh={vi.fn()}
        now={NOW}
      />,
    );
    expect(screen.queryByRole("button", { name: "Refresh preview" })).toBeNull();
    expect(screen.getByText("Preview from Dec 6")).toBeInTheDocument();
  });

  it("is wired through BlockRenderer with the page's preview", () => {
    render(
      <BlockRenderer
        block={block}
        data={{ source_url: URL_ }}
        linkPreview={view()}
        refreshPreview={vi.fn()}
        now={NOW}
      />,
    );
    expect(screen.getByRole("link", { name: /Pad Thai, the Weeknight Way/ })).toBeInTheDocument();
  });
});

describe("refresh control states", () => {
  it("Refresh preview → Refreshing… (busy) → the page looks again", async () => {
    let resolve: (v: { ok: true; status: "ready" }) => void = () => undefined;
    const refresh = vi.fn(
      () =>
        new Promise<{ ok: true; status: "ready" }>((r) => {
          resolve = r;
        }),
    );
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view()}
        refresh={refresh}
        now={NOW}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));
    const busy = await screen.findByRole("button", { name: /Refreshing…/ });
    expect(busy).toHaveAttribute("aria-busy", "true");
    await act(async () => resolve({ ok: true, status: "ready" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Refresh preview" })).toBeInTheDocument();
  });

  it("a refusal (cooldown) and a failed attempt are said politely; the kept preview and its date stay", async () => {
    const refresh = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: "Try again in 20 seconds." })
      .mockResolvedValueOnce({
        ok: true,
        status: "ready",
        message: "That page couldn't be read just now. The link still works.",
      });
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view()}
        refresh={refresh}
        now={NOW}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));
    expect(await screen.findByText("Try again in 20 seconds.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Try again in 20 seconds.");
    // Under load the transition can still be pending right after the text appears.
    fireEvent.click(await screen.findByRole("button", { name: "Refresh preview" }));
    expect(await screen.findByText(/couldn't be read just now/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pad Thai/ })).toBeInTheDocument();
    expect(screen.getByText("Preview from Dec 6")).toBeInTheDocument();
  });

  it("right after a save (or while a fetch runs) it says so; the block itself never polls", () => {
    vi.useFakeTimers();
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ status: "none", title: null, siteName: null, description: null, fetchedAt: null })}
        refresh={vi.fn()}
        updatedAt={new Date(NOW.getTime() - 3000)}
        now={NOW}
      />,
    );
    expect(screen.getByText("Fetching the preview…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh preview" })).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("the page has one poller though Source renders twice: 6 looks over 12 s, then it stops", () => {
    vi.useFakeTimers();
    const data = structuredClone(fixtures.recipes[0]) as Record<string, unknown>;
    data.source_url = URL_;
    const { container } = render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data, updatedAt: new Date(NOW.getTime() - 3000).toISOString() }}
        config={recipesPack.view.detail}
        linkPreview={view({
          status: "pending",
          title: null,
          siteName: null,
          description: null,
          fetchedAt: null,
        })}
        now={NOW}
      />,
    );
    expect(container.querySelectorAll("[data-placement]")).toHaveLength(2);
    expect(screen.getAllByText("Fetching the preview…")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(14_000));
    expect(router.refresh).toHaveBeenCalledTimes(6);
    act(() => vi.advanceTimersByTime(60_000));
    expect(router.refresh).toHaveBeenCalledTimes(6);
  });

  it("an old record with no preview yet is not 'fetching'", () => {
    render(
      <LinkPreviewBlock
        block={block}
        data={{ source_url: URL_ }}
        preview={view({ status: "none", title: null, siteName: null, description: null, fetchedAt: null })}
        refresh={vi.fn()}
        updatedAt={new Date("2026-11-01T00:00:00Z")}
        now={NOW}
      />,
    );
    expect(screen.queryByText("Fetching the preview…")).toBeNull();
  });
});

describe("a photo taken from the link (spec 08)", () => {
  it("is credited 'Photo from <site>', linked to the page", () => {
    const data = structuredClone(fixtures.recipes[0]) as Record<string, unknown>;
    data.photo = {
      src: "/media/0b9d7d3e-6b8f-4f0e-9f59-2d5f0e3c9a11",
      alt: "Pad thai",
      origin: "source_link",
      credit: { author: "Serious Eats", source_url: URL_ },
    };
    const cover = coverFace(recipesPack.view.collection.cards?.cover as CoverSpec, data, "Pad Thai");
    render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data }}
        config={recipesPack.view.detail}
        cover={cover}
      />,
    );
    const credit = screen.getByRole("link", { name: "Photo from Serious Eats" });
    expect(credit).toHaveAttribute("href", URL_);
  });

  it("history names the system writer 'Link preview', with its own mark", () => {
    expect(actorLabel({ actor: "system", actorDetail: "link-preview" })).toBe("Link preview");
    const { container } = render(<Provenance actor="system" detail="link-preview" />);
    expect(screen.getByText("Link preview")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("where Source sits (spec 08 §6)", () => {
  it("in the leading sidebar from lg; below lg after the method and tweaks, just above the footer", () => {
    const data = structuredClone(fixtures.recipes[0]) as Record<string, unknown>;
    data.source_url = URL_;
    data.personal_tweaks = "- Less sugar.";
    const { container } = render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data, updatedAt: "2026-12-01T00:00:00Z" }}
        config={recipesPack.view.detail}
        linkPreview={view()}
        footer={<span>Last change</span>}
      />,
    );
    const inSidebar = container.querySelector("aside [data-placement='sidebar']");
    const atEnd = container.querySelector("[data-placement='end']");
    expect(inSidebar?.className).toContain("max-lg:hidden");
    expect(atEnd?.className).toContain("lg:hidden");
    const tweaks = screen.getByRole("region", { name: "Your tweaks" });
    const method = screen.getByRole("region", { name: "Method" });
    const footer = container.querySelector("footer");
    expect(method.compareDocumentPosition(atEnd as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(tweaks.compareDocumentPosition(atEnd as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(atEnd?.compareDocumentPosition(footer as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The ingredients and rating stay in the sidebar, Source is its last block.
    expect(container.querySelector("aside")?.lastElementChild).toBe(inSidebar);
  });
});
