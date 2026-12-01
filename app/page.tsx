import { UralWordmark } from "@/components/logo";

// Placeholder until the entry screen lands (milestone 1). Wordless by design.
export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center p-8">
      <UralWordmark className="h-16 w-auto text-fg sm:h-24" />
    </main>
  );
}
