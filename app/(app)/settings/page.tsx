import { Suspense } from "react";
import Link from "next/link";
import { SignedIn } from "@/components/app/signed-in";

/** Settings. More controls arrive with later milestones. */
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SignedIn>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          <h1 className="text-base font-semibold">Settings</h1>
          <p className="mt-6">
            <Link href="/settings/about" className="underline underline-offset-4">
              About and privacy
            </Link>
          </p>
        </main>
      </SignedIn>
    </Suspense>
  );
}
