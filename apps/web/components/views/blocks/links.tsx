import { getField } from "@core/domain";
import { ExternalLinkIcon, LinkIcon, MailIcon, PhoneIcon } from "lucide-react";
import { linkLabel, SAFE_LINK_REL, safeHref } from "@/lib/view-utils/links";
import { isPlainObject } from "@/lib/view-utils/objects";
import { BlockFrame } from "./block-frame";

type Kind = "email" | "phone" | "url";

export interface LinksBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: {
    title?: string;
    items: readonly { field: string; kind: Kind; label_key?: string; url_key?: string }[];
  };
  data: Record<string, unknown>;
}

export interface LinkItem {
  kind: Kind;
  href: string;
  /** What is printed: the address, the number, or the link's label. */
  text: string;
  /** For web links: the domain, shown beside the label. */
  domain?: string;
}

// Deliberately narrow: one address, no query string (so a stored value cannot add cc / body).
const EMAIL = /^[^\s@?&#/:]+@[^\s@?&#/:]+\.[^\s@?&#/:]+$/;

function strings(value: unknown): string[] {
  if (typeof value === "string") return value.trim() === "" ? [] : [value.trim()];
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => (typeof v === "string" && v.trim() !== "" ? [v.trim()] : []));
}

function emailItem(address: string): LinkItem | undefined {
  return EMAIL.test(address) ? { kind: "email", href: `mailto:${address}`, text: address } : undefined;
}

function phoneItem(number: string): LinkItem | undefined {
  // tel: takes the digits (and a leading +); the stored spelling is what people read.
  const digits = number.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /\d{3,}/.test(digits) ? { kind: "phone", href: `tel:${digits}`, text: number } : undefined;
}

function urlItem(url: unknown, label: unknown): LinkItem | undefined {
  const href = safeHref(url);
  if (!href || href.startsWith("mailto:")) return undefined;
  const host = new URL(href).hostname.replace(/^www\./, "");
  const text = typeof label === "string" && label.trim() !== "" ? label.trim() : linkLabel(href);
  return { kind: "url", href, text, ...(text === host ? {} : { domain: host }) };
}

/** The usable contact actions a record holds, in config order; anything unsafe or malformed is left out. */
export function linkItems(block: LinksBlockProps["block"], data: Record<string, unknown>): LinkItem[] {
  return block.items.flatMap((item) => {
    const value = getField(data, item.field);
    if (item.kind === "email") return strings(value).flatMap((s) => emailItem(s) ?? []);
    if (item.kind === "phone") return strings(value).flatMap((s) => phoneItem(s) ?? []);
    if (item.url_key !== undefined) {
      const urlKey = item.url_key;
      if (!Array.isArray(value)) return [];
      return value.flatMap((v) =>
        isPlainObject(v) ? (urlItem(v[urlKey], item.label_key ? v[item.label_key] : undefined) ?? []) : [],
      );
    }
    return strings(value).flatMap((s) => urlItem(s, undefined) ?? []);
  });
}

const ICON = { email: MailIcon, phone: PhoneIcon, url: LinkIcon } as const;
const ACTION = { email: "Email", phone: "Call", url: "Open" } as const;

/**
 * Quiet contact actions (spec 01 `links` block, 2026-12-07): an email opens the mail app, a phone
 * number the dialer, a web link a new tab (http(s) only, `rel="noopener noreferrer nofollow"`, its
 * domain shown). Only what the person or their assistant stored; nothing is looked up.
 */
export function LinksBlock({ block, data, level }: LinksBlockProps) {
  const items = linkItems(block, data);
  if (items.length === 0) return null;
  return (
    <BlockFrame level={level} title={block.title}>
      <ul className="-mx-1.5 flex flex-col">
        {items.map((item) => {
          const Icon = ICON[item.kind];
          const external = item.kind === "url";
          return (
            <li key={`${item.kind}-${item.href}`}>
              <a
                href={item.href}
                {...(external ? { target: "_blank", rel: SAFE_LINK_REL } : {})}
                className="group flex min-h-10 items-center gap-2.5 rounded-md px-1.5 py-1.5 outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
              >
                <Icon
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
                />
                <span className="sr-only">{ACTION[item.kind]} </span>
                <span className="min-w-0 truncate group-hover:underline">{item.text}</span>
                {item.domain ? (
                  <span className="min-w-0 truncate text-muted-foreground text-xs">{item.domain}</span>
                ) : null}
                {external ? (
                  <>
                    <ExternalLinkIcon
                      aria-hidden
                      className="ml-auto size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </>
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>
    </BlockFrame>
  );
}
