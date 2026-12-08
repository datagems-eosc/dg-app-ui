"use client";

import { createContext, useContext } from "react";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

export interface PowerSearchValue {
  principalId: string;
  access: PowerSearchAccess;
  /** Reads access again, e.g. after the Gateway refused a run. */
  recheck: () => void;
  gateway: PowerSearchGateway;
  datasetIds: readonly string[];
}

const PowerSearchContext = createContext<PowerSearchValue | null>(null);

export const PowerSearchProvider = PowerSearchContext.Provider;

/** Null outside the main Chat: no SQL runner there. */
export const usePowerSearch = () => useContext(PowerSearchContext);
