"use client";

import { useEffect, useState } from "react";
import { dubaiDate } from "./crm";

export function useDubaiCallingDate() {
  const [today, setToday] = useState(dubaiDate);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const update = () => setToday(dubaiDate());
    update();
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return { today, day: selected ?? today, setDay: (value: string) => {
    if (value) setSelected(value === today ? null : value);
  } };
}
