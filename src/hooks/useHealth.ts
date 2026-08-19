"use client";

import { useEffect, useState } from "react";
import type { HealthReport } from "@/lib/types";

export function useHealth(): HealthReport | null {
  const [health, setHealth] = useState<HealthReport | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/health")
      .then((r) => r.json())
      .then((d: HealthReport) => alive && setHealth(d))
      .catch(() => alive && setHealth({ muapi: false, agent: false, atlas: false, model: "?" }));
    return () => {
      alive = false;
    };
  }, []);
  return health;
}
