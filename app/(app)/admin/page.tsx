import { Suspense } from "react";
import { PeopleAdmin } from "@/components/admin/people-admin";
import { listPeople } from "@/lib/admin/people";
import { getAdmin } from "@/lib/auth/guards";

/** The admin page (PLAN.md section 8.9). Only the owner can see it. */
export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <Admin />
    </Suspense>
  );
}

async function Admin() {
  if (!(await getAdmin())) return null;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="mb-6 text-base font-semibold">Admin</h1>
      <PeopleAdmin initial={await listPeople()} />
    </main>
  );
}
