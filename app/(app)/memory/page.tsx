import { Suspense } from "react";
import { SignedIn } from "@/components/app/signed-in";

/** What ural remembers about the person. Arrives with milestone 3. */
export default function MemoryPage() {
  return (
    <Suspense fallback={null}>
      <SignedIn>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          <h1 className="text-base font-semibold">Memory</h1>
          <p className="mt-3 text-muted">Nothing here yet.</p>
        </main>
      </SignedIn>
    </Suspense>
  );
}
