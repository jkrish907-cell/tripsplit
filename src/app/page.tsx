import Link from "next/link";
import { MapPinned, Receipt, Scale, Users } from "lucide-react";
import { DemoButton } from "@/components/demo-button";
import { MyTrips } from "@/components/my-trips";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const features = [
  { icon: MapPinned, title: "Multi-stop routes", body: "Add stops anywhere and pick a travel mode for every leg." },
  { icon: Users, title: "Join any time", body: "Share a code. Late joiners only pay for what they were there for." },
  { icon: Receipt, title: "Quick expenses", body: "Equal or exact splits in a few taps, always adding up to the rupee." },
  { icon: Scale, title: "Fair settle-up", body: "Charts, per-person spend, and the fewest payments to square up." },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-10 pt-14">
      <div className="mb-2 inline-flex w-fit items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
        Group trips, minus the maths
      </div>
      <h1 className="text-4xl font-semibold tracking-tight">
        Trip<span className="text-primary">Split</span>
      </h1>
      <p className="mt-3 text-muted-foreground">
        Plan the route together, log costs as you go, and get a fair settlement when the trip ends.
      </p>

      <div className="mt-8 flex flex-col gap-3">
        <Link href="/trips/new" className={cn(buttonVariants({ size: "lg" }), "h-12 text-base")}>
          Create a trip
        </Link>
        <Link
          href="/join"
          className={cn(buttonVariants({ size: "lg", variant: "outline" }), "h-12 text-base")}
        >
          Join with a code
        </Link>
        <DemoButton />
        <p className="text-center text-xs text-muted-foreground">
          The demo is your own private copy of a 4-person Rajasthan trip. Explore, edit, close it.
        </p>
      </div>

      <MyTrips />

      <ul className="mt-10 grid gap-3">
        {features.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3 rounded-xl border bg-card p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
              <Icon className="size-5" />
            </div>
            <div>
              <p className="font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
