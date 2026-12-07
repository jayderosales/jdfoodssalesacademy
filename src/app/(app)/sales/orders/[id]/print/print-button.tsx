"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui";

/** Print / Save as PDF; with ?auto=1 the print dialog opens as soon as the slip loads. */
export function PrintButton({ auto = false }: { auto?: boolean }) {
  useEffect(() => {
    if (auto) window.print();
  }, [auto]);
  return <Button type="button" onClick={() => window.print()}>Print / Save as PDF</Button>;
}
