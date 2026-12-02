import { Suspense } from "react";
import { MemoryList } from "@/components/memory/memory-list";
import { getPerson } from "@/lib/auth/guards";
import { listMemories } from "@/lib/memory/store";

/** What ural remembers about the person (PLAN.md section 8.6). */
export default function MemoryPage() {
  return (
    <Suspense fallback={null}>
      <Memory />
    </Suspense>
  );
}

async function Memory() {
  const person = await getPerson();
  if (!person) return null;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="text-base font-semibold">Memory</h1>
      <p className="mt-2 text-muted">
        Short facts ural keeps about you, so you don&apos;t have to repeat them. They are sent
        along with your messages. You can also say &ldquo;forget that&rdquo; in a chat.
      </p>
      <MemoryList initial={await listMemories(person.id)} />
    </main>
  );
}
