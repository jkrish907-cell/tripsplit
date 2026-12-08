"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { BarChart3, FlaskConical, MapPinned, Receipt, Scale } from "lucide-react";
import { cn } from "@/lib/utils";

const tabs = [
  { slug: "route", label: "Route", icon: MapPinned },
  { slug: "expenses", label: "Expenses", icon: Receipt },
  { slug: "balances", label: "Balances", icon: Scale },
  { slug: "summary", label: "Summary", icon: BarChart3 },
  { slug: "simulator", label: "What-if", icon: FlaskConical },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const { tripId } = useParams<{ tripId: string }>();
  return (
    <nav aria-label="Trip navigation" className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {tabs.map(({ slug, label, icon: Icon }) => {
          const href = `/trips/${tripId}/${slug}`;
          const active = pathname.startsWith(href);
          return (
            <li key={slug}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 py-2.5 text-xs font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
