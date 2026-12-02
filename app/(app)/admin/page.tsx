import { Suspense } from "react";
import type { Metadata } from "next";
import { PeopleAdmin } from "@/components/admin/people-admin";
import { listPeople } from "@/lib/admin/people";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "admin · ural" };

/** The admin page (PLAN.md section 8.9). Only the owner can see it. */
export default function AdminPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="mb-6 text-base font-semibold">Admin</h1>
      <Suspense fallback={null}>
        <People />
      </Suspense>
    </main>
  );
}

async function People() {
  await requireAdmin();
  return <PeopleAdmin initial={await listPeople()} />;
}
