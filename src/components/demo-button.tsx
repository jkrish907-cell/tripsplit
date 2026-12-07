"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { rememberName } from "@/lib/auth";
import { createDemoTrip } from "@/lib/demo";
import { friendlyError } from "@/lib/errors";
import { isSupabaseConfigured } from "@/lib/supabase/client";

/** One tap: a private, fully filled copy of the sample Rajasthan trip, with you as Aman (admin). */
export function DemoButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!isSupabaseConfigured) return null;

  async function start() {
    setBusy(true);
    try {
      const id = await createDemoTrip();
      rememberName("Aman");
      toast.success("Demo ready! You're Aman, the admin. Neha joined today (Day 4).");
      router.push(`/trips/${id}/expenses`);
    } catch (e) {
      toast.error(friendlyError(e));
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" size="lg" className="h-12 text-base" onClick={start} disabled={busy}>
      {busy ? <Spinner /> : <Sparkles />}
      {busy ? "Setting up your demo trip…" : "Try a demo trip"}
    </Button>
  );
}
