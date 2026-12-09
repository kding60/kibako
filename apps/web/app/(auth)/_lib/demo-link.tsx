/**
 * "Look around the demo" (spec 09 D11) under the sign-in and sign-up forms, only when the demo is on.
 * A plain anchor, not next/link: `/demo` starts a session, and a prefetch must never do that.
 */
export function DemoLink() {
  return (
    <p>
      Not sure yet?{" "}
      <a href="/demo" rel="nofollow" className="link font-semibold text-foreground">
        Look around the demo
      </a>
    </p>
  );
}
