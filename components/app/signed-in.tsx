import "server-only";
import type { ReactNode } from "react";
import { getPerson } from "@/lib/auth/guards";

/**
 * Renders its children only for someone who is signed in. Pages without data
 * of their own wrap their content in this (inside <Suspense>), so nothing of
 * a page reaches a visitor who is looking at the entry screen.
 */
export async function SignedIn({ children }: { children: ReactNode }) {
  return (await getPerson()) ? children : null;
}
