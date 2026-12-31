import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// The categories, each `{ id, name, pilotIds }`: `categories`, null until read. `change(send, meanwhile)` makes a change with
// `send()`, a call the server answers with the whole list, and resolves to that list, or null where it was refused, having said
// why. `meanwhile`, where given, is the list to show until it answers.
export default function useCategories(toast) {
  const [categories, setCategories] = useState(null);
  // The changes made, as an answer that a newer change has overtaken mustn't be shown.
  const changes = useRef(0);

  const read = useCallback(async () => {
    const startedAt = changes.current;
    const list = await api.get("/api/categories");
    if (startedAt === changes.current) setCategories(list);
  }, []);

  useEffect(() => {
    read().catch((error) => toast(error.message, "error"));
  }, [read, toast]);

  const change = async (send, meanwhile = null) => {
    changes.current += 1;
    const mine = changes.current;
    if (meanwhile) setCategories(meanwhile);
    try {
      const list = await send();
      if (mine === changes.current) setCategories(list);
      return list;
    } catch (error) {
      toast(error.message, "error");
      if (meanwhile) read().catch(() => {});
      return null;
    }
  };

  return { categories, change };
}
