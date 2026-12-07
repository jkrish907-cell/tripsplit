/**
 * Row types mirroring supabase/migrations/20261207000000_init.sql.
 * Keep in sync with the SQL by hand. Money columns are integer paise.
 * Timestamps arrive as ISO strings, dates as "YYYY-MM-DD".
 */
import type { Category } from "@/lib/money";

export const TRAVEL_MODES = ["car", "bus", "train", "flight", "bike", "walk"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = {
  car: "Car / cab",
  bus: "Bus",
  train: "Train",
  flight: "Flight",
  bike: "Bike / scooter",
  walk: "Walk",
};

export const CATEGORY_LABELS: Record<Category, string> = {
  stay: "Stay",
  food: "Food",
  transport: "Transport",
  activities: "Activities",
  shopping: "Shopping",
  other: "Other",
};

export type SplitType = "equal" | "exact" | "weights";
export type Role = "admin" | "member";

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: string;
  time_zone: string;
  join_code: string;
  status: "open" | "closed";
  closed_at: string | null;
  budget_paise: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface TripMember {
  id: string;
  trip_id: string;
  user_id: string | null;
  display_name: string;
  role: Role;
  joined_at: string;
  left_at: string | null;
  upi_id: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface Stop {
  id: string;
  trip_id: string;
  name: string;
  position: number;
  lat: number | null;
  lng: number | null;
  arrive_at: string | null;
  depart_at: string | null;
  stay_minutes: number | null;
  notes: string | null;
  /** Mode from this stop to the next one; null on the last stop. */
  travel_mode: TravelMode | null;
  travel_notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface Expense {
  id: string;
  trip_id: string;
  title: string;
  amount_paise: number;
  category: Category;
  expense_date: string;
  paid_by: string;
  split_type: SplitType;
  is_fixed_cost: boolean;
  stop_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface ExpenseShare {
  trip_id: string;
  expense_id: string;
  member_id: string;
  share_paise: number;
  weight: number | null;
}

export interface Settlement {
  id: string;
  trip_id: string;
  from_member: string;
  to_member: string;
  amount_paise: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Activity {
  id: number;
  trip_id: string;
  actor_member: string | null;
  kind: string;
  subject: string | null;
  detail: string | null;
  amount_paise: number | null;
  created_at: string;
}

export interface TripPreview {
  trip_id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string;
  end_date: string;
  status: "open" | "closed";
  member_count: number;
  already_member: boolean;
  open_placeholders: { id: string; display_name: string }[];
}

/** Arguments for supabase.rpc("save_expense", …). */
export interface SaveExpenseArgs {
  p_trip_id: string;
  p_title: string;
  p_amount_paise: number;
  p_category: Category;
  p_expense_date: string;
  p_paid_by: string;
  p_split_type: SplitType;
  p_shares: { member_id: string; share_paise: number; weight?: number | null }[];
  p_is_fixed_cost?: boolean;
  p_stop_id?: string | null;
  p_notes?: string | null;
  p_expense_id?: string | null;
  p_expected_version?: number | null;
}

/** Postgres error codes the RPCs raise on purpose, so the UI can react to them. */
export const DB_ERRORS = {
  /** Someone else saved first (optimistic lock). Reload and retry. */
  CONFLICT: "40001",
  /** Not found (bad join code, deleted expense). */
  NOT_FOUND: "P0002",
  /** Not a member / not allowed. */
  FORBIDDEN: "42501",
  /** Unique violation, e.g. two people inserted a stop at the same spot. Retry. */
  UNIQUE: "23505",
} as const;
