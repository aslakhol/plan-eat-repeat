import { UtensilsCrossed } from "lucide-react";
import { api, type RouterInputs } from "../../utils/api";
import { useEffect, useMemo, useState } from "react";
import { addWeeks, differenceInCalendarWeeks, isSameDay } from "date-fns";
import { useRouter } from "next/router";
import { Button } from "~/components/ui/button";
import { Day } from "./Day";
import { WeekSelect } from "../WeekSelect";
import { ReadRefreshStatus } from "~/components/ReadRefreshStatus";
import { useToday } from "~/hooks/use-today";
import { useDinnerDrag } from "./useDinnerDrag";
import { buildDinnerPlanningWeek, reorderDays } from "~/lib/dinner-planning";
import {
  isPlanSlotDate,
  planSlotDateFromString,
} from "~/lib/editor-navigation";

export const PlanView = () => {
  const router = useRouter();
  const [weekOffSet, setWeekOffSet] = useState(0);
  const trpc = api.useUtils();

  const today = useToday();
  const dateQuery =
    typeof router.query.date === "string" && isPlanSlotDate(router.query.date)
      ? router.query.date
      : undefined;
  const requestedDate = useMemo(
    () => (dateQuery ? planSlotDateFromString(dateQuery) : undefined),
    [dateQuery],
  );

  useEffect(() => {
    if (!requestedDate) return;
    setWeekOffSet(
      differenceInCalendarWeeks(requestedDate, today, { weekStartsOn: 1 }),
    );
  }, [requestedDate, today]);

  const week = useMemo(
    () => buildDinnerPlanningWeek(addWeeks(today, weekOffSet)),
    [today, weekOffSet],
  );

  const weekQuery = api.plan.weekOverview.useQuery({ startOfWeek: week.start });
  const weekShown = weekQuery.isSuccess && !weekQuery.isPlaceholderData;
  const tonightDinnerId = weekQuery.data?.plans.find((p) =>
    isSameDay(p.date, today),
  )?.dinner.id;

  // Prefetching after the week is shown keeps these out of its request batch.
  useEffect(() => {
    if (!weekShown) return;
    for (const offset of [1, -1]) {
      void trpc.plan.weekOverview.prefetch(
        { startOfWeek: addWeeks(week.start, offset) },
        { staleTime: 60 * 1000 },
      );
    }
    if (tonightDinnerId) {
      void trpc.dinner.get.prefetch(
        { dinnerId: tonightDinnerId },
        { staleTime: 60 * 1000 },
      );
    }
  }, [weekShown, week, tonightDinnerId, trpc]);

  // Render the new order in the same frame as the drop, before the mutation notifies subscribers.
  const [pending, setPending] = useState<RouterInputs["plan"]["reorderWeek"]>();
  const reorder = api.plan.reorderWeek.useMutation({
    onSettled: async () => {
      await Promise.all([
        trpc.plan.invalidate(),
        trpc.dinner.summaries.invalidate(),
      ]);
      setPending(undefined);
    },
  });
  const slots = week.days.map((day) =>
    weekQuery.data?.plans.find((p) => isSameDay(p.date, day.date)),
  );
  const { handlers, insertion } = useDinnerDrag((drop) => {
    const request = {
      ...drop,
      days: week.days.map(({ date }, i) => {
        const plan = slots[i];
        return {
          date,
          plan: plan ? { id: plan.id, dinnerId: plan.dinner.id } : null,
        };
      }),
    };
    setPending(request);
    reorder.mutate(request);
  }, !!pending || !weekShown);
  // Cards move with their dinners, so map each one back to its preview date.
  const labels = insertion
    ? reorderDays(week.days, {
        ...insertion,
        from: insertion.to,
        to: insertion.from,
      })
    : week.days;
  const displayed =
    pending &&
    +pending.days[0]!.date === +week.start &&
    pending.days.every((day, i) => day.plan?.id === slots[i]?.id)
      ? reorderDays(slots, pending)
      : slots;

  if (weekQuery.isPending) {
    return (
      <div className="flex h-[50vh] w-full items-center justify-center">
        <UtensilsCrossed className="text-primary animate-spin" />
      </div>
    );
  }

  if (!weekQuery.data) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <h1 className="font-serif text-2xl">Couldn&apos;t load this week</h1>
        <Button
          disabled={weekQuery.isFetching}
          onClick={() => void weekQuery.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 pb-24 md:gap-6 md:pb-0">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-foreground font-serif text-3xl font-normal">
            Week
          </h1>
          <ReadRefreshStatus queries={[weekQuery]} />
        </div>
        <div className="hidden md:block">
          <WeekSelect setWeekOfSet={setWeekOffSet} weekLabel={week.label} />
        </div>
      </div>

      <div {...handlers} className="plan-week grid grid-cols-1 gap-2.5">
        {week.days.map((day, i) => (
          <Day
            key={day.dateTime}
            date={labels[i]!.date}
            today={today}
            plannedDinner={displayed[i]?.dinner}
            openOnLoad={
              requestedDate ? isSameDay(requestedDate, day.date) : false
            }
            onCloseRequestedDate={() => {
              if (dateQuery) {
                void router.replace("/", undefined, { shallow: true });
              }
            }}
          />
        ))}
      </div>
      <div className="pointer-events-none fixed bottom-[94px] left-0 right-0 z-40 flex justify-center px-3 md:hidden">
        <WeekSelect
          setWeekOfSet={setWeekOffSet}
          weekLabel={week.label}
          floating
        />
      </div>
    </div>
  );
};
