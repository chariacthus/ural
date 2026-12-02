"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon, SparkleIcon } from "@/components/icons";
import { Chip } from "@/components/ui/controls";
import { MenuItem, Popover } from "@/components/ui/popover";
import { AUTO_MODEL, type ModelInfo } from "@/lib/chat/contract";
import { shortModelName } from "@/lib/chat/display";
import { getJson } from "@/lib/client/api";

/*
 * The model chip (PLAN.md section 8.2): "auto" lets ural pick a model for
 * each message; the list lets a person choose any free model instead. The
 * list is fetched the first time the chip is opened and then kept.
 */

let loaded: Promise<ModelInfo[]> | null = null;

function loadModels(): Promise<ModelInfo[]> {
  loaded ??= getJson<{ models: ModelInfo[] }>("/api/models")
    .then((data) => data.models)
    .catch(() => {
      loaded = null; // try again next time
      return [];
    });
  return loaded;
}

type Props = {
  /** AUTO_MODEL or a model id. */
  value: string;
  onChange: (value: string) => void;
  /** Where the list opens: above the composer, below the chips row. */
  side?: "top" | "bottom";
  align?: "start" | "end";
};

export function ModelChip({ value, onChange, side = "bottom", align = "start" }: Props) {
  const label = value === AUTO_MODEL ? "auto" : shortModelName(value);
  return (
    <Popover
      label="Model"
      side={side}
      align={align}
      panelClassName="max-h-[50vh] w-72 max-w-[80vw] overflow-y-auto"
      trigger={(props) => (
        <Chip {...props} aria-label={`Model: ${label}`} icon={<SparkleIcon className="size-4" />}>
          <span className="max-w-32 truncate">{label}</span>
          <ChevronDownIcon className="size-4 text-muted" />
        </Chip>
      )}
    >
      {(close) => (
        <ModelList
          value={value}
          onPick={(id) => {
            onChange(id);
            close();
          }}
        />
      )}
    </Popover>
  );
}

function ModelList({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const [models, setModels] = useState<ModelInfo[] | null>(null);

  useEffect(() => {
    let current = true;
    void loadModels().then((list) => {
      if (current) setModels(list);
    });
    return () => {
      current = false;
    };
  }, []);

  return (
    <>
      <MenuItem selected={value === AUTO_MODEL} onClick={() => onPick(AUTO_MODEL)}>
        <span className="block font-medium">auto</span>
        <span className="block text-xs text-muted">ural picks a model for each message</span>
      </MenuItem>
      {models === null && <p className="px-3 py-2 text-sm text-muted">Loading models…</p>}
      {models?.length === 0 && (
        <p className="px-3 py-2 text-sm text-muted">The model list is not available right now.</p>
      )}
      {models?.map((model) => (
        <MenuItem key={model.id} selected={value === model.id} onClick={() => onPick(model.id)}>
          <span className="block">{shortModelName(model.name)}</span>
          {(model.vision || model.private) && (
            <span className="block text-xs text-muted">
              {[model.vision && "reads images", model.private && "works in private mode"]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </MenuItem>
      ))}
    </>
  );
}
