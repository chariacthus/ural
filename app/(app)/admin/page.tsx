import { Suspense } from "react";
import { PeopleAdmin } from "@/components/admin/people-admin";
import { listPeople } from "@/lib/admin/people";
import { getAdmin } from "@/lib/auth/guards";
import { getDailyUsage } from "@/lib/openrouter";
import { searchesThisMonth } from "@/lib/search/usage";

/** Tavily's free plan: searches per month. */
const FREE_SEARCHES = 1000;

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

  const [people, usage, searches] = await Promise.all([
    listPeople(),
    getDailyUsage(),
    searchesThisMonth(),
  ]);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="mb-6 text-base font-semibold">Admin</h1>
      <dl className="mb-8 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-surface px-4 py-3">
          <dt className="text-sm text-muted">Messages today</dt>
          <dd className="mt-1 text-base font-semibold tabular-nums">
            {usage ? `${usage.used}/${usage.limit}` : "unknown"}
          </dd>
        </div>
        <div className="rounded-xl bg-surface px-4 py-3">
          <dt className="text-sm text-muted">Web searches this month</dt>
          <dd className="mt-1 text-base font-semibold tabular-nums">
            {searches}/{FREE_SEARCHES}
          </dd>
        </div>
      </dl>
      <PeopleAdmin initial={people} />
    </main>
  );
}
