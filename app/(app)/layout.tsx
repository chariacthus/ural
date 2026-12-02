import { Suspense, type ReactNode } from "react";
import { AppProvider } from "@/components/app/app-context";
import { AppShell } from "@/components/app/app-shell";
import { EntryScreen } from "@/components/entry/entry-screen";
import { lockSecondsLeft } from "@/lib/auth/lock-hint";
import { getCurrentPerson } from "@/lib/auth/session";
import { listChats } from "@/lib/chat/store";

/*
 * Everything inside the app sits behind this gate. Someone who is not signed
 * in gets the entry screen instead, at whatever address they asked for.
 *
 * The gate reads the session cookie, so it renders per request and must be
 * inside <Suspense> (Next.js Cache Components). For a visitor without a
 * session cookie it never touches the database, so the entry screen shows
 * even when the database is asleep.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={null}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}

async function Gate({ children }: { children: ReactNode }) {
  const person = await getCurrentPerson();

  if (!person) return <EntryScreen lockedForSeconds={await lockSecondsLeft()} />;

  return (
    <AppProvider
      person={{ name: person.name, isAdmin: person.isAdmin }}
      initialChats={await listChats(person.id)}
    >
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}
