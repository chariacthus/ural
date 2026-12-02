import type { Metadata } from "next";

export const metadata: Metadata = { title: "settings · ural" };

/** Settings. The controls arrive with later milestones. */
export default function SettingsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="text-base font-semibold">Settings</h1>
      <p className="mt-3 text-muted">Nothing here yet.</p>
    </main>
  );
}
