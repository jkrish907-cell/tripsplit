import Link from "next/link";
import { AlertTriangle, Loader2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin", className)} aria-hidden />;
}

/** Centered message for whole-page states (error, no access, not configured). */
export function PageMessage({
  icon: Icon = AlertTriangle,
  title,
  body,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-accent text-primary">
        <Icon className="size-6" />
      </div>
      <h1 className="text-lg font-semibold">{title}</h1>
      {body && <div className="mt-2 text-sm text-muted-foreground">{body}</div>}
      <div className="mt-6 flex flex-col gap-2">{action}</div>
    </main>
  );
}

export function ErrorMessage({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <PageMessage
      title="Something went wrong"
      body={message}
      action={
        <>
          {onRetry && <Button onClick={onRetry}>Try again</Button>}
          <Link href="/" className={buttonVariants({ variant: "ghost" })}>
            Go home
          </Link>
        </>
      }
    />
  );
}

export function NotConfigured() {
  return (
    <PageMessage
      title="Almost there"
      body={
        <>
          Supabase isn&apos;t connected yet. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>.env.local</code> (see <code>.env.example</code>) and restart.
        </>
      }
    />
  );
}

/** Generic list skeleton for loading tabs. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-3" aria-busy aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 rounded-xl" />
      ))}
    </div>
  );
}
