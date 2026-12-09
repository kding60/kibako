"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 max-w-2xl items-stretch overflow-hidden rounded-md border border-input bg-card">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-3 py-2.5 font-mono text-[0.8125rem] leading-5">
        {value}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-auto rounded-none border-0 border-input border-l px-3 sm:h-auto"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        <span aria-hidden className="w-11 text-left">
          {copied ? "Copied" : "Copy"}
        </span>
        <span className="sr-only">{copied ? "Copied" : `Copy ${label}`}</span>
      </Button>
    </div>
  );
}
