import { Suspense, type ReactNode } from "react";
import { headers } from "next/headers";
import { AppProvider } from "@/components/app/app-context";
import { AppShell } from "@/components/app/app-shell";
import { EntryScreen } from "@/components/entry/entry-screen";
import { clientIp } from "@/lib/api/client-ip";
import { hashIp } from "@/lib/auth/keys";
import { lockedForSeconds } from "@/lib/auth/rate-limit";
import { getCurrentPerson } from "@/lib/auth/session";
import { listChats } from "@/lib/chat/store";

/*
 * Everything inside the app sits behind this gate. Someone who is not signed
 * in gets the entry screen instead, at whatever address they asked for.
 *
 * The gate reads the session cookie, so it renders per request and must be
 * inside <Suspense> (Next.js Cache Components).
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

  if (!person) {
    const ipHash = hashIp(clientIp(await headers()));
    return <EntryScreen lockedForSeconds={await lockedForSeconds(ipHash)} />;
  }

  return (
    <AppProvider
      person={{ name: person.name, isAdmin: person.isAdmin }}
      initialChats={await listChats(person.id)}
    >
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}
