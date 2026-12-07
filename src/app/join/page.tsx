"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { Field } from "@/components/form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function JoinPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const clean = code.replace(/[^a-z0-9]/gi, "").toUpperCase();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (clean.length === 6) router.push(`/join/${clean}`);
  }

  return (
    <main className="mx-auto w-full max-w-md px-5 pt-6 pb-12">
      <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm", className: "-ml-2 mb-4" })}>
        <ArrowLeft /> Back
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Join a trip</h1>
      <p className="mt-1 text-sm text-muted-foreground">Enter the 6-character code your friend shared.</p>
      <form onSubmit={onSubmit} className="mt-6 grid gap-4">
        <Field label="Join code" htmlFor="code" hint="Letters and numbers, e.g. K7PX2M">
          <Input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={8}
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="K7PX2M"
            className="h-14 text-center font-mono text-2xl tracking-[0.4em] uppercase"
          />
        </Field>
        <Button type="submit" size="lg" className="h-12 text-base" disabled={clean.length !== 6}>
          Continue
        </Button>
      </form>
    </main>
  );
}
