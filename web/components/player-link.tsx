"use client";

import * as React from "react";
import Link from "next/link";
import { playerHref } from "@/lib/player-slug";

/** A player's name (or card) that opens his full page. Works inside rows and cards that have their own click. */
export function PlayerLink({ id, name, className = "hover:text-brand hover:underline", children }: { id: number; name: string; className?: string; children?: React.ReactNode }) {
  return (
    <Link href={playerHref(id, name)} prefetch={false} className={className} title={`${name}: full player page`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {children ?? name}
    </Link>
  );
}
