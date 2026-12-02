import { Suspense } from "react";
import { SettingsPanel } from "@/components/settings/settings-panel";
import { getPerson } from "@/lib/auth/guards";

/** Settings (PLAN.md section 8.7). */
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const person = await getPerson();
  if (!person) return null;
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="text-base font-semibold">Settings</h1>
      <SettingsPanel soundOn={person.soundOn} />
    </main>
  );
}
