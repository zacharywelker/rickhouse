"use client";

import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlaceMapLazy } from "@/components/map/place-map-lazy";
import type { useMapLinkImport } from "./use-map-link-import";

export function MapLinkImport({ control, saving }: {
  control: ReturnType<typeof useMapLinkImport>;
  saving: boolean;
}) {
  const id = useId();
  const [showPin, setShowPin] = useState(false);
  const pin = control.preview?.pin;
  const points = useMemo(() => pin ? [{
    id: 0, name: "Imported pin", href: "", lat: pin.latitude, lng: pin.longitude,
  }] : [], [pin]);
  const tileUrl = control.preview?.map.tileUrl;
  const importDisabled = saving || control.pending || !control.url.trim();

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">
        Paste a maps link
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          placeholder="https://"
          className="h-8 min-w-48 flex-1"
          maxLength={4096}
          value={control.url}
          disabled={saving}
          onChange={(event) => { setShowPin(false); control.changeUrl(event.target.value); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat && !importDisabled) void control.readLink();
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={importDisabled} onClick={() => {
          setShowPin(false);
          void control.readLink();
        }}>Import</Button>
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-xs text-muted-foreground empty:mt-0">{control.message}</p>
      {pin ? (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {tileUrl ? (
            <button type="button" className="text-sm underline underline-offset-2" aria-expanded={showPin}
              onClick={() => setShowPin((open) => !open)}>{showPin ? "Hide pin" : "View pin"}</button>
          ) : null}
          <button type="button" className="text-sm underline underline-offset-2" disabled={saving}
            onClick={() => { setShowPin(false); control.removePin(); }}>Remove imported pin</button>
        </div>
      ) : null}
      {showPin && tileUrl && control.preview ? (
        <div className="mt-2">
          <PlaceMapLazy points={points} tileUrl={tileUrl} attribution={control.preview.map.attribution} styleUrls={control.preview.map.styleUrls}
            single height={176} reportStatus={false} fallback="The pin preview couldn’t start." />
        </div>
      ) : null}
    </div>
  );
}
