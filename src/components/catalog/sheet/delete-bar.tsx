"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { usePopup } from "@/components/popup/popup";
import { deleteBottleAction } from "@/app/(app)/bottles/actions";
import { deleteExpressionAction } from "@/app/(app)/expressions/actions";
import { ConfirmBar } from "./confirm-bar";

/**
 * The confirmation under a zone header after Delete label or Delete bottle. A label with bottles is refused up front (Close);
 * otherwise the action runs and, on success, the page goes where the old delete buttons went (the popup, if there is one, reports
 * it). A failure is said in the bar, which stays.
 */
export function DeleteBar({
  target,
  onKeep,
}: {
  target: { kind: "label"; id: number; bottles: number } | { kind: "bottle"; id: number; title: string };
  onKeep: () => void;
}) {
  const router = useRouter();
  const popup = usePopup();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await (target.kind === "label" ? deleteExpressionAction(target.id) : deleteBottleAction(target.id)).catch(
      (): null => null,
    );
    if (!result || !result.ok) {
      setPending(false);
      setError(result ? result.error : "Could not reach Rickhouse. Try again.");
      return;
    }
    if (popup) {
      popup.deleted();
      return;
    }
    // Where the old delete buttons went: the label list, or the bottle list.
    router.push(target.kind === "label" ? "/expressions" : "/bottles");
    router.refresh();
  };

  if (target.kind === "label") {
    const n = target.bottles;
    if (n > 0) return <ConfirmBar blocked message={`This label still has ${n} ${n === 1 ? "bottle" : "bottles"}. Move or delete them first.`} onKeep={onKeep} />;
    return <ConfirmBar message={error ?? "Delete this label? This cannot be undone."} confirmLabel="Yes, delete the label" onConfirm={() => void confirm()} onKeep={onKeep} />;
  }
  return (
    <ConfirmBar
      message={error ?? `Delete ${target.title}? This removes the bottle and its photos and pour log for good. Its tasting notes stay on the label.`}
      confirmLabel="Yes, delete the bottle"
      onConfirm={() => void confirm()}
      onKeep={onKeep}
    />
  );
}
