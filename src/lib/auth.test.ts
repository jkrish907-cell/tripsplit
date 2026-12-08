import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ensureSignedIn } from "./auth";

const fakeUser = { id: "user-1" } as User;

describe("ensureSignedIn", () => {
  it("returns existing session user without calling signInAnonymously", async () => {
    const getSession = vi.fn(async () => ({ data: { session: { user: fakeUser } }, error: null }));
    const signInAnonymously = vi.fn();
    const client = { auth: { getSession, signInAnonymously } } as unknown as SupabaseClient;

    await expect(ensureSignedIn(client)).resolves.toEqual(fakeUser);
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent sign-in requests into a single signInAnonymously call", async () => {
    let resolveAnon!: (v: { data: { user: User }; error: null }) => void;
    const getSession = vi.fn(async () => ({ data: { session: null }, error: null }));
    const signInAnonymously = vi.fn(
      () =>
        new Promise<{ data: { user: User }; error: null }>((res) => {
          resolveAnon = res;
        }),
    );
    const client = { auth: { getSession, signInAnonymously } } as unknown as SupabaseClient;

    const p1 = ensureSignedIn(client);
    const p2 = ensureSignedIn(client);
    const p3 = ensureSignedIn(client);

    // Let getSession resolve so signInAnonymously is invoked once.
    await Promise.resolve();
    await Promise.resolve();
    resolveAnon({ data: { user: fakeUser }, error: null });

    const [u1, u2, u3] = await Promise.all([p1, p2, p3]);
    expect(u1).toEqual(fakeUser);
    expect(u2).toEqual(fakeUser);
    expect(u3).toEqual(fakeUser);
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("allows retry after a transient authentication failure", async () => {
    const getSession = vi.fn(async () => ({ data: { session: null }, error: null }));
    const signInAnonymously = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({ data: { user: null }, error: new Error("Service unavailable") })
      .mockResolvedValueOnce({ data: { user: fakeUser }, error: null });
    const client = { auth: { getSession, signInAnonymously } } as unknown as SupabaseClient;

    await expect(ensureSignedIn(client)).rejects.toThrow("Network error");
    await expect(ensureSignedIn(client)).rejects.toThrow("Service unavailable");
    await expect(ensureSignedIn(client)).resolves.toEqual(fakeUser);
    expect(signInAnonymously).toHaveBeenCalledTimes(3);
  });
});
