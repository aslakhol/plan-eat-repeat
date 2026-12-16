import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mock, test } from "node:test";

import { createPrismaClient } from "@planeatrepeat/db";

const { loadEnvConfig } = createRequire(import.meta.url)(
  "@next/env",
) as typeof import("@next/env");
loadEnvConfig(process.cwd());

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for integration tests");
}

mock.module("@clerk/nextjs/server", {
  namedExports: {
    clerkClient: () =>
      Promise.reject(
        new Error("The test user should already exist in the database"),
      ),
    getAuth: () => ({ userId: null }),
  },
});

const { planRouter } = await import("./api/routers/plan");

void test("Week overview lists this Household's week by Dinner name only", async () => {
  const db = createPrismaClient(databaseUrl);
  const marker = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userId = `plan-week-${marker}`;
  await db.user.create({ data: { id: userId } });
  const [household, otherHousehold] = await Promise.all(
    ["own", "other"].map((name) =>
      db.household.create({
        data: { name: `${name} ${marker}`, slug: `${name}-${marker}` },
      }),
    ),
  );
  assert(household && otherHousehold);
  await db.membership.create({
    data: { userId, householdId: household.id, role: "ADMIN" },
  });
  const caller = planRouter.createCaller({
    db,
    auth: {
      userId,
      sessionClaims: { metadata: { householdId: household.id } },
    },
  } as Parameters<typeof planRouter.createCaller>[0]);
  const startOfWeek = new Date("2026-09-28T00:00:00Z");

  try {
    const planned = await db.dinner.create({
      data: {
        name: "Tacos",
        notes: "Warm the tortillas.",
        householdId: household.id,
        Plan: {
          create: [
            { date: new Date("2026-09-30T00:00:00Z") },
            { date: new Date("2026-10-05T00:00:00Z") },
          ],
        },
      },
    });
    await db.dinner.create({
      data: {
        name: "Neighbour's soup",
        householdId: otherHousehold.id,
        Plan: { create: { date: new Date("2026-09-29T00:00:00Z") } },
      },
    });

    const { plans } = await caller.weekOverview({ startOfWeek });

    assert.deepEqual(
      plans.map(({ date, dinner }) => ({ date, dinner })),
      [
        {
          date: new Date("2026-09-30T00:00:00Z"),
          dinner: { id: planned.id, name: "Tacos" },
        },
      ],
    );
  } finally {
    await db.dinner.deleteMany({
      where: { householdId: { in: [household.id, otherHousehold.id] } },
    });
    await db.household.deleteMany({
      where: { id: { in: [household.id, otherHousehold.id] } },
    });
    await db.user.delete({ where: { id: userId } });
    await db.$disconnect();
  }
});

void test("Reordering swaps dinners, shifts empty days and rejects stale drops", async () => {
  const db = createPrismaClient(databaseUrl);
  const userId = crypto.randomUUID();
  const dates = Array.from({ length: 7 }, (_, i) => new Date(2026, 11, 14 + i));
  const household = await db.household.create({
    data: {
      name: "Plan",
      slug: userId,
      Members: { create: { role: "ADMIN", user: { create: { id: userId } } } },
      Dinners: {
        create: ["Wrap", "Soup", "Taco"].map((name, i) => ({
          name,
          Plan: { create: { date: dates[i + 2]! } },
        })),
      },
    },
  });
  const caller = planRouter.createCaller({ db, auth: { userId } } as Parameters<
    typeof planRouter.createCaller
  >[0]);
  async function readWeek() {
    const { plans } = await caller.weekOverview({ startOfWeek: dates[0]! });
    return dates.map((date) => {
      const entry = plans.find((p) => +p.date === +date);
      return {
        date,
        plan: entry ? { id: entry.id, dinnerId: entry.dinner.id } : null,
      };
    });
  }
  try {
    const days = await readWeek();
    const [, , wrap, soup, taco] = days.map((day) => day.plan);
    const swap = { days, from: 2, to: 4, mode: "swap" as const };
    await caller.reorderWeek(swap);
    await assert.rejects(caller.reorderWeek(swap), { code: "CONFLICT" });
    const swapped = await readWeek();
    assert.deepEqual(
      swapped.map((day) => day.plan),
      [null, null, taco, soup, wrap, null, null],
    );
    await caller.reorderWeek({ days: swapped, from: 4, to: 0, mode: "insert" });
    assert.deepEqual(
      (await readWeek()).map((day) => day.plan),
      [wrap, null, null, taco, soup, null, null],
    );
  } finally {
    await db.dinner.deleteMany({ where: { householdId: household.id } });
    await db.household.delete({ where: { id: household.id } });
    await db.user.delete({ where: { id: userId } });
    await db.$disconnect();
  }
});
