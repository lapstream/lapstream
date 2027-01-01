import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

const nothing = () => {};

// A list the server has at `path`, and the changes a page makes to what is in it: `list`, null until it loads, and
// `busy` while a change is on its way. `during(work)` makes a change and resolves to what `work` does, and
// `send(request, message)` to the request's answer, or null where it was refused, having said why; `message` is what to
// say once it is done, or makes that of the answer. Each reads the list again. `ready`, where given, is waited for
// before the list is read.
export default function useEditedList(path, toast, ready = nothing) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      await ready();
      setList(await api.get(path));
    } catch (error) {
      toast(error.message, "error");
    }
  }, [path, toast, ready]);
  useEffect(() => {
    load();
  }, [load]);

  const during = async (work) => {
    setBusy(true);
    const done = await work();
    if (done) await load();
    setBusy(false);
    return done;
  };
  const send = (request, message) =>
    during(async () => {
      try {
        const answer = await request();
        toast(typeof message === "function" ? message(answer) : message, "success");
        return answer;
      } catch (error) {
        toast(error.message, "error");
        return null;
      }
    });

  return { list, busy, during, send };
}
