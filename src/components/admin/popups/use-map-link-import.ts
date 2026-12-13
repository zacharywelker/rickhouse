"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { previewMapLinkAction } from "@/app/(app)/admin/actions";
import type { PinnableResource } from "@/lib/map/pinnable";
import { proposeMapImport, sameImportPlace, type ImportFields, type ImportProposal } from "@/lib/map-link/merge";
import type { MapLinkPin } from "@/lib/map-link/parse";
import { normalizeLocation, placeRegionLabel, type Location } from "@/lib/places";

type Preview = {
  token: string;
  place: Location;
  pin: MapLinkPin;
  map: { tileUrl: string | null; attribution: string };
};

type Props = {
  resource: PinnableResource;
  id: number | null;
  current: ImportFields;
  online?: boolean;
  clearSaveError: () => void;
  onApply: (values: ImportFields, updated: ImportProposal["updated"]) => void;
};

function resultText(proposal: ImportProposal, preview: Preview | null, online?: boolean) {
  const messages: string[] = [];
  if (proposal.updated.length) {
    const labels = { name: "Name", city: "City", state: placeRegionLabel(proposal.values.country), country: "Country" };
    const fields = new Intl.ListFormat("en", { type: "conjunction" }).format(proposal.updated.map((key) => labels[key]));
    messages.push(`Updated ${fields}.`);
  }
  if (preview) messages.push(preview.pin.approximate ? "From the map centre. Check the pin." : "Pin ready.");
  else if (proposal.pin) messages.push("Import the link again to use its pin.");
  else if (!online) messages.push("This link didn’t provide a usable pin.");
  return messages.join(" ") || "The link had nothing to add to this form.";
}

export function useMapLinkImport(props: Props) {
  const latest = useRef(props);
  const request = useRef(0);
  useLayoutEffect(() => { latest.current = props; });
  useLayoutEffect(() => () => { request.current += 1; }, []);

  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);

  function changeUrl(value: string) {
    request.current += 1;
    setPending(false);
    setUrl(value);
    setMessage("");
    setPreview(null);
  }

  async function readLink() {
    if (pending || !url.trim()) return;
    const started = latest.current;
    const sequence = ++request.current;
    started.clearSaveError();
    setPending(true);
    setMessage("Reading the link…");
    setPreview(null);
    try {
      const linkForm = new FormData();
      linkForm.set("mapsLink", url);
      const result = await previewMapLinkAction(started.resource, started.id, linkForm, started.current, started.online);
      if (sequence !== request.current) return;
      if (!result.ok) {
        setMessage(result.error);
        return;
      }

      const live = latest.current;
      const proposal = proposeMapImport(live.current, result.details, { online: live.online });
      const matched = result.preview && proposal.pin &&
        sameImportPlace(result.preview.place, normalizeLocation(proposal.values));
      const next = matched && result.preview && proposal.pin ? { ...result.preview, pin: proposal.pin } : null;
      if (proposal.updated.length) live.onApply(proposal.values, proposal.updated);
      setPreview(next);
      setMessage(resultText(proposal, next, live.online));
    } catch {
      if (sequence === request.current) setMessage("Could not reach the server. Try importing again.");
    } finally {
      if (sequence === request.current) setPending(false);
    }
  }

  function removePin() {
    if (!preview) return;
    latest.current.clearSaveError();
    setPreview(null);
    setMessage("Imported pin removed.");
  }

  function placeChanged(next: { city: string; state: string; country: string }) {
    if (preview && !sameImportPlace(preview.place, normalizeLocation(next))) removePin();
  }

  function addPreview(form: FormData) {
    if (preview && !props.online) form.set("mapImportPreview", preview.token);
    return form;
  }

  return { url, pending, message, preview, changeUrl, readLink, removePin, placeChanged, addPreview };
}
