"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { FlaskConical } from "lucide-react";
import { ErrorMessage, ListSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { useTripMoney } from "@/lib/expenses/use-trip-money";
import { useScenarios } from "@/lib/simulator/scenarios";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { BuilderSim } from "./builder-sim";
import { CompareSim } from "./compare-sim";
import { QuickSim } from "./quick-sim";

type SimulatorTab = "quick" | "builder" | "compare";

const TABS: { value: SimulatorTab; label: string }[] = [
  { value: "quick", label: "Quick" },
  { value: "builder", label: "Builder" },
  { value: "compare", label: "Compare" },
];

export function SimulatorView() {
  const { trip } = useTrip();
  const money = useTripMoney();
  const scenarios = useScenarios(trip.id);
  const [tab, setTab] = useState<SimulatorTab>("quick");
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<SimulatorTab, HTMLButtonElement | null>>>({});

  function focusTab(next: SimulatorTab) {
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      focusTab(TABS[nextIdx].value);
    }
  }

  if (money.error && !money.expenses) return <ErrorMessage message={money.error} onRetry={money.refresh} />;
  if (!money.expenses || !money.computed) return <ListSkeleton rows={5} />;
  if (money.computed.error || !money.computed.summary) {
    return <ErrorMessage message={money.computed.error ?? "Couldn't load trip expenses."} onRetry={money.refresh} />;
  }

  const payments = money.computed.payments.map((p) => ({
    from: p.from_member,
    to: p.to_member,
    amount: p.amount_paise,
  }));

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">What-if</h1>
          <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
            HYPOTHETICAL
          </Badge>
        </div>
        <span className="text-xs text-muted-foreground">Saved locally only</span>
      </div>

      <div className="grid grid-cols-3 rounded-lg bg-muted p-0.5 text-xs font-medium" role="tablist" aria-label="Simulator mode">
        {TABS.map((t, idx) => {
          const active = tab === t.value;
          return (
            <button
              key={t.value}
              ref={(el) => {
                tabRefs.current[t.value] = el;
              }}
              id={`sim-tab-${t.value}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`sim-panel-${t.value}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(t.value)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
              className={cn(
                "rounded-md py-2 transition outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div
        id={`sim-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`sim-tab-${tab}`}
        tabIndex={0}
        className="min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
      >
        {tab === "quick" && (
          <QuickSim
            expenses={money.expenses}
            payments={payments}
            scenarios={scenarios.list}
            onCreateScenario={(input) => {
              const created = scenarios.create(input);
              setSelectedScenarioId(created.id);
              return created;
            }}
            onSaveScenario={(scn) => {
              const saved = scenarios.save(scn);
              setSelectedScenarioId(saved.id);
              return saved;
            }}
          />
        )}

        {tab === "builder" && (
          <BuilderSim
            expenses={money.expenses}
            payments={payments}
            scenarios={scenarios.list}
            selectedId={selectedScenarioId}
            onSelectId={setSelectedScenarioId}
            onCreateScenario={scenarios.create}
            onSaveScenario={scenarios.save}
            onDuplicateScenario={scenarios.duplicate}
            onRemoveScenario={scenarios.remove}
          />
        )}

        {tab === "compare" && (
          <CompareSim
            expenses={money.expenses}
            payments={payments}
            scenarios={scenarios.list}
            onOpenScenario={(id) => {
              setSelectedScenarioId(id);
              setTab("builder");
            }}
            onRenameScenario={scenarios.rename}
            onDuplicateScenario={scenarios.duplicate}
            onRemoveScenario={scenarios.remove}
            onGoToQuick={() => setTab("quick")}
          />
        )}
      </div>

      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <FlaskConical className="size-3.5 shrink-0" />
        HYPOTHETICAL mode: nothing here changes real trip expenses or balances.
      </p>
    </div>
  );
}
