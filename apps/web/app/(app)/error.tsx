"use client";

import { Button } from "@/components/ui/button";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-xl py-10">
      <h1 className="t-page">This page didn’t load</h1>
      <p className="mt-4 text-base text-muted-foreground">
        The data could not be read just now. Your records are safe; try again in a moment.
      </p>
      <Button className="mt-7" size="sm" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
