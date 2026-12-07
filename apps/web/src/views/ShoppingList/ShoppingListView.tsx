import { OdaShoppingMenu } from "./OdaShoppingMenu";
import { OdaTransferProgress } from "./OdaTransferProgress";
import { useOdaShopping } from "./use-oda-shopping";
import {
  ChevronDown,
  MoreHorizontal,
  Plus,
  Share2,
  UtensilsCrossed,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { shoppingCategories } from "@planeatrepeat/shared";
import { useShoppingCategoryHeadings } from "~/hooks/use-shopping-category-headings";
import { badgeVariants } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { DetailsMenu } from "~/components/ui/details-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { api, type RouterOutputs } from "~/utils/api";
import { toast } from "~/components/ui/use-toast";
import { ReadRefreshStatus } from "~/components/ReadRefreshStatus";
import { cn } from "~/lib/utils";
import {
  shoppingCategoriesQueryOptions,
  shoppingChoicesQueryOptions,
} from "~/lib/query-freshness";
import { shoppingIdentity } from "~/lib/shopping-matching";
import type { ShoppingEdit } from "./use-edit-shopping-item";
import { useShopping } from "./ShoppingProvider";
import { EditItemSheet } from "./EditItemSheet";
import { DinnerSourceActions } from "./DinnerSourceActions";
import { useDinnerNames } from "./use-dinner-names";
import {
  ShoppingItemCreationTrigger,
  useShoppingItemCreation,
} from "./ShoppingItemCreationContext";

type ShoppingItem = RouterOutputs["shoppingList"]["list"]["items"][number];
const RECENT_OPEN_KEY = "plan-eat-repeat:recently-used-open";
const VISIBLE_DINNER_TAGS = 2;
const dinnerTagClassName = cn(
  badgeVariants({ variant: "outline" }),
  "text-muted-foreground block bg-white py-[3px] text-[10.5px] font-semibold leading-none",
);

function ShoppingItemRow({
  item,
  dinnerNames = [],
  onEdit,
  onMove,
  recent = false,
  pending = false,
  moveDisabled = false,
}: {
  item: ShoppingItem;
  dinnerNames?: string[];
  onEdit: () => void;
  onMove: () => void;
  recent?: boolean;
  pending?: boolean;
  moveDisabled?: boolean;
}) {
  const label = [item.name, item.note].filter(Boolean).join(", ");

  return (
    <li className="bg-secondary/70 flex items-center rounded-[14px]">
      <button
        type="button"
        aria-label={
          recent ? `Add ${label} to shopping list` : `Remove ${label} from list`
        }
        disabled={moveDisabled}
        onClick={onMove}
        className="hover:bg-secondary focus-visible:ring-ring flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-[14px] px-3.5 py-3 text-left outline-none [overflow-wrap:anywhere] focus-visible:ring-2"
      >
        {recent && <Plus className="text-muted-foreground size-4 shrink-0" />}
        <span className="min-w-0">
          <span className="font-serif text-[17px]">{item.name}</span>
          {item.note && (
            <span className="text-muted-foreground ml-1 text-[13px]">
              {item.note}
            </span>
          )}
          {dinnerNames.length > 0 && (
            <span className="mt-1.5 flex gap-1">
              {dinnerNames.slice(0, VISIBLE_DINNER_TAGS).map((name, index) => (
                <span
                  key={index}
                  className={cn(dinnerTagClassName, "min-w-0 truncate")}
                >
                  {name}
                </span>
              ))}
              {dinnerNames.length > VISIBLE_DINNER_TAGS && (
                <span className={cn(dinnerTagClassName, "shrink-0")}>
                  +{dinnerNames.length - VISIBLE_DINNER_TAGS} more
                </span>
              )}
            </span>
          )}
        </span>
      </button>
      {(item.amount !== null || item.unit !== null) && (
        <button
          type="button"
          aria-label={`Edit quantity for ${label}`}
          disabled={pending}
          onClick={onEdit}
          className="bg-background border-border hover:bg-accent focus-visible:ring-ring max-w-[35%] rounded-lg border px-2 py-1 text-sm font-semibold outline-none [overflow-wrap:anywhere] focus-visible:ring-2"
        >
          {[item.amount, item.unit].filter((value) => value !== null).join(" ")}
        </button>
      )}
      <button
        type="button"
        aria-label={`Edit ${label}`}
        disabled={pending}
        onClick={onEdit}
        className="text-muted-foreground border-border hover:bg-accent focus-visible:ring-ring mx-2 flex size-8 shrink-0 items-center justify-center rounded-lg border bg-white outline-none focus-visible:ring-2"
      >
        <MoreHorizontal className="size-5" />
      </button>
    </li>
  );
}

export function ShoppingListView() {
  const { enabled: showCategoryHeadings } = useShoppingCategoryHeadings();
  const { openDinnerPicker } = useShoppingItemCreation();
  const {
    pendingItems,
    pendingDinnerAdditions,
    failedDinnerAdditions,
    retryDinnerAddition,
    dismissDinnerAddition,
    list,
    recent,
    moveItem,
    items,
    recentItems: movedRecentItems,
    pendingOwnIds,
    editingOwnIds,
    failedEdits,
    editItem,
    dismissFailedEdit,
    resolveOwnId,
    clearItems,
    pendingRemovals,
    failedRemovals,
    retryRemoval,
    dismissRemoval,
    removingOwnIds,
  } = useShopping();
  const dinnerNames = useDinnerNames();
  const pendingIdentities = new Set(
    pendingItems.map((item) => shoppingIdentity(item.name, item.note)),
  );
  const [clearOpen, setClearOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [editingItem, setEditingItem] = useState<{
    item: ShoppingItem;
    recent: boolean;
    draft?: ShoppingEdit["input"];
    failedKey?: string;
  } | null>(null);
  const [recentOpen, setRecentOpen] = useState(true);
  useEffect(() => {
    try {
      setRecentOpen(localStorage.getItem(RECENT_OPEN_KEY) !== "false");
    } catch {
      // The accordion still works when browser storage is unavailable.
    }
  }, []);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const utils = api.useUtils();
  // Wait for the page's essential reads so preparation uses a later HTTP batch.
  const readyToPrepare = !list.isPending && !recent.isPending;
  useEffect(() => {
    if (!readyToPrepare) return;
    void utils.shoppingList.categories.prefetch(
      undefined,
      shoppingCategoriesQueryOptions,
    );
    void utils.shoppingList.sources.prefetch(
      undefined,
      shoppingChoicesQueryOptions,
    );
  }, [readyToPrepare, utils]);
  // Keep pending additions separate so polling cannot erase them, and only
  // deduplicate the unspecified requirements created by autocomplete.
  const optimisticItems = pendingItems.filter((item, index) => {
    const identity = shoppingIdentity(item.name, item.note);
    return (
      pendingItems.findIndex(
        (other) => shoppingIdentity(other.name, other.note) === identity,
      ) === index &&
      !items.some(
        (saved) =>
          saved.amount === null &&
          saved.unit === null &&
          shoppingIdentity(saved.name, saved.note) === identity,
      )
    );
  });
  const hasItems =
    items.length > 0 ||
    optimisticItems.length > 0 ||
    pendingDinnerAdditions.length > 0;
  const oda = useOdaShopping(
    items,
    pendingItems.length > 0 ||
      pendingDinnerAdditions.length > 0 ||
      pendingOwnIds.size > 0 ||
      editingOwnIds.size > 0 ||
      pendingRemovals.length > 0,
  );
  const isEmpty = list.data !== undefined && !hasItems && !oda.progress;
  const recentItems = movedRecentItems.filter(
    (item) => !pendingIdentities.has(shoppingIdentity(item.name, item.note)),
  );

  const shareDisabled =
    !items.length ||
    pendingItems.length > 0 ||
    pendingDinnerAdditions.length > 0 ||
    pendingOwnIds.size > 0 ||
    editingOwnIds.size > 0 ||
    sharing;
  const shoppingText = [
    "Shopping list",
    "",
    ...items.map((item) => {
      const quantity = [item.amount, item.unit]
        .filter((value) => value !== null)
        .join(" ");
      const label = [item.name, item.note].filter(Boolean).join(", ");
      return [quantity, label].filter(Boolean).join(" ").replace(/\s+/g, " ");
    }),
  ].join("\n");

  const copyList = async () => {
    try {
      await navigator.clipboard.writeText(shoppingText);
      toast({ title: "Shopping list copied" });
    } catch {
      toast({ variant: "destructive", title: "Could not copy shopping list" });
    }
  };

  const shareList = async () => {
    const data = { text: shoppingText };
    if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) {
      await copyList();
      return;
    }
    setSharing(true);
    try {
      await navigator.share(data);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast({
        variant: "destructive",
        title: "Could not share shopping list",
        description: "Use Copy list in the shopping list menu.",
      });
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-4 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h1 className="min-w-0 font-serif text-[30px] leading-tight max-[360px]:text-[26px]">
            Shopping list
          </h1>
          <ReadRefreshStatus queries={[list, recent]} />
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-9 shrink-0 gap-1.5 rounded-full bg-white px-3 max-[360px]:w-9 max-[360px]:px-0"
          disabled={shareDisabled}
          onClick={() => void shareList()}
        >
          <Share2 aria-hidden="true" className="size-4" />
          <span className="max-[360px]:sr-only">Share</span>
        </Button>
        <DetailsMenu ref={menuRef} className="relative">
          <Button
            asChild
            variant="outline"
            size="icon"
            className="size-9 shrink-0 rounded-full bg-white"
          >
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <MoreHorizontal className="size-4" />
              <span className="sr-only">Shopping list actions</span>
            </summary>
          </Button>
          <div className="border-border absolute right-0 z-20 mt-2 w-44 rounded-xl border bg-white p-1 shadow-lg">
            <button
              type="button"
              className="hover:bg-muted w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold disabled:opacity-50"
              disabled={shareDisabled}
              onClick={() => {
                menuRef.current?.removeAttribute("open");
                void copyList();
              }}
            >
              Copy list
            </button>
            <Link
              href="/shopping-list/usually-have"
              className="hover:bg-muted block w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold"
              onClick={() => menuRef.current?.removeAttribute("open")}
            >
              Usually have
            </Link>
            <button
              type="button"
              className="hover:bg-muted w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold disabled:opacity-50"
              disabled={!hasItems || pendingRemovals.length > 0}
              onClick={() => {
                menuRef.current?.removeAttribute("open");
                setClearOpen(true);
              }}
            >
              Clear the list
            </button>
            <OdaShoppingMenu
              oda={oda}
              onAction={() => menuRef.current?.removeAttribute("open")}
            />
          </div>
        </DetailsMenu>
      </header>
      <OdaTransferProgress oda={oda} />
      {pendingDinnerAdditions.map((addition) => (
        <p key={addition.operationId} role="status" className="mb-3 text-sm">
          Adding {addition.dinners.map(({ name }) => name).join(", ")}…
        </p>
      ))}
      {failedDinnerAdditions.map((addition) => (
        <div
          key={addition.operationId}
          role="alert"
          className="mb-3 rounded-xl border p-3"
        >
          <p>
            Could not add {addition.dinners.map(({ name }) => name).join(", ")}.
          </p>
          <Button variant="ghost" onClick={() => retryDinnerAddition(addition)}>
            Retry
          </Button>
          <Button
            variant="ghost"
            onClick={() => dismissDinnerAddition(addition.operationId)}
          >
            Dismiss
          </Button>
        </div>
      ))}
      {pendingRemovals.map((removal) => (
        <p key={removal.key} role="status" className="mb-3 text-sm">
          {removal.kind === "clear"
            ? "Clearing shopping list…"
            : `Deleting ${removal.item.name}…`}
        </p>
      ))}
      {failedRemovals.map((removal) => (
        <div
          key={removal.key}
          role="alert"
          className="mb-3 rounded-xl border p-3"
        >
          <p>
            {removal.kind === "clear"
              ? "Could not clear the list."
              : `Could not delete ${removal.item.name}.`}
          </p>
          {removal.kind === "clear" ? (
            <Button variant="ghost" onClick={() => retryRemoval(removal)}>
              Retry
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                const current = [...items, ...recentItems].find(
                  (item) =>
                    resolveOwnId(item.ownItemId) ===
                    resolveOwnId(removal.item.ownItemId),
                );
                if (current)
                  setEditingItem({
                    item: current,
                    recent: recentItems.includes(current),
                  });
                dismissRemoval(removal.key);
              }}
            >
              Review item
            </Button>
          )}
          <Button variant="ghost" onClick={() => dismissRemoval(removal.key)}>
            Dismiss
          </Button>
        </div>
      ))}
      {failedEdits.map((edit) => (
        <div key={edit.key} role="alert" className="mb-3 rounded-xl border p-3">
          <p>Could not save {edit.input.name}.</p>
          <Button variant="ghost" onClick={() => editItem(edit, edit.key)}>
            Retry
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              setEditingItem({
                item: edit.item,
                recent: edit.recent,
                draft: edit.input,
                failedKey: edit.key,
              })
            }
          >
            Edit failed draft
          </Button>
          <Button variant="ghost" onClick={() => dismissFailedEdit(edit.key)}>
            Dismiss
          </Button>
        </div>
      ))}

      {list.isError && !list.data && (
        <p role="alert" className="text-destructive mb-4 text-sm">
          Could not refresh the list. Check your connection.
        </p>
      )}
      {!isEmpty && (
        <ShoppingItemCreationTrigger>
          <button
            type="button"
            className="border-border text-muted-foreground mb-2 flex min-h-12 w-full items-center gap-2 rounded-[14px] border border-dashed px-3.5 text-sm font-semibold"
          >
            <Plus className="size-4" /> Add an item
          </button>
        </ShoppingItemCreationTrigger>
      )}
      {list.isPending && (
        <div role="status" className="flex items-center justify-center py-8">
          <UtensilsCrossed
            aria-hidden="true"
            className="text-primary animate-spin"
          />
          <span className="sr-only">Loading shopping list…</span>
        </div>
      )}
      {(list.data !== undefined || optimisticItems.length > 0) &&
        (isEmpty ? (
          <div
            className={cn(
              "flex flex-col items-center justify-center gap-5 px-4",
              recentItems.length ? "min-h-[35dvh] py-8" : "min-h-[60dvh]",
            )}
          >
            <h2 className="font-serif text-xl">Nothing on the list</h2>
            <div className="flex w-full max-w-sm flex-col gap-2.5">
              <ShoppingItemCreationTrigger>
                <Button
                  variant="outline"
                  className="h-12 w-full max-w-sm rounded-xl bg-white"
                >
                  Add an item
                </Button>
              </ShoppingItemCreationTrigger>
              <DinnerSourceActions onSelect={openDinnerPicker} />
            </div>
          </div>
        ) : (
          <ul className="space-y-2" aria-label="Shopping items">
            {optimisticItems.map((item) => (
              <li
                key={item.id}
                aria-busy="true"
                className="bg-secondary/70 flex min-h-14 items-center rounded-[14px] px-3.5 py-3 [overflow-wrap:anywhere]"
              >
                <span>
                  <span className="font-serif text-[17px]">{item.name}</span>
                  {item.note && (
                    <span className="text-muted-foreground ml-1 text-[13px]">
                      {item.note}
                    </span>
                  )}
                </span>
              </li>
            ))}
            {items.map((item, index) => (
              <Fragment key={item.id}>
                {showCategoryHeadings &&
                  list.data &&
                  item.ownItem.category !==
                    items[index - 1]?.ownItem.category && (
                    <li
                      className="px-1 pt-4 first:pt-2 [&+li]:!mt-1"
                      role="presentation"
                    >
                      <h2 className="text-muted-foreground text-sm font-bold">
                        {
                          shoppingCategories[item.ownItem.category][
                            list.data.shoppingLanguage
                          ]
                        }
                      </h2>
                    </li>
                  )}
                <ShoppingItemRow
                  item={item}
                  dinnerNames={dinnerNames(item.dinnerIds)}
                  pending={
                    pendingOwnIds.has(item.ownItemId) ||
                    pendingIdentities.has(
                      shoppingIdentity(item.name, item.note),
                    )
                  }
                  moveDisabled={
                    editingOwnIds.has(item.ownItemId) ||
                    pendingIdentities.has(
                      shoppingIdentity(item.name, item.note),
                    )
                  }
                  onMove={() => moveItem({ item, recent: false })}
                  onEdit={() => setEditingItem({ item, recent: false })}
                />
              </Fragment>
            ))}
          </ul>
        ))}

      {recent.isError && (
        <p role="alert" className="text-destructive mt-4 text-sm">
          Could not refresh recently used items. Check your connection.
        </p>
      )}
      {list.data && recentItems.length > 0 && (
        <section className="mt-6" aria-label="Recently used">
          <h2>
            <button
              type="button"
              aria-expanded={recentOpen}
              aria-controls="recent-shopping-items"
              className="focus-visible:ring-ring mb-2 flex min-h-12 w-full items-center justify-between rounded-lg text-left font-serif text-xl outline-none focus-visible:ring-2"
              onClick={() => {
                const open = !recentOpen;
                setRecentOpen(open);
                try {
                  localStorage.setItem(RECENT_OPEN_KEY, String(open));
                } catch {
                  // Keep the choice in memory when browser storage is unavailable.
                }
              }}
            >
              Recently used
              <ChevronDown
                className={cn(
                  "size-5 transition-transform",
                  recentOpen && "rotate-180",
                )}
              />
            </button>
          </h2>
          <ul
            id="recent-shopping-items"
            hidden={!recentOpen}
            className="space-y-2"
            aria-label="Recently used items"
          >
            {recentItems.map((item) => (
              <ShoppingItemRow
                key={item.id}
                item={item}
                recent
                moveDisabled={
                  editingOwnIds.has(item.ownItemId) ||
                  pendingRemovals.some((removal) => removal.kind === "clear")
                }
                pending={
                  pendingOwnIds.has(item.ownItemId) ||
                  removingOwnIds.has(item.ownItemId)
                }
                onMove={() => moveItem({ item, recent: true })}
                onEdit={() => setEditingItem({ item, recent: true })}
              />
            ))}
          </ul>
        </section>
      )}

      {editingItem && (
        <EditItemSheet
          key={editingItem.failedKey ?? editingItem.item.id}
          draft={editingItem.draft}
          failedKey={editingItem.failedKey}
          item={editingItem.item}
          dinnerNames={
            editingItem.recent ? [] : dinnerNames(editingItem.item.dinnerIds)
          }
          recent={editingItem.recent}
          onClose={() => setEditingItem(null)}
        />
      )}
      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Clear the list?</DialogTitle>
            <DialogDescription>
              Remove all items from your shopping list?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setClearOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                clearItems();
                setClearOpen(false);
              }}
            >
              Clear the list
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
