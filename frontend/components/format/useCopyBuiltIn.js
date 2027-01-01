import { useNavigate } from "react-router-dom";
import { useToast } from "../Toast";
import { addressOf } from "./formatAddress";
import { api } from "@/lib/api";

// Saves a copy of a built-in format, by its key, for the user to change, and opens it ready for that on the Format
// page's view `layout`.
export default function useCopyBuiltIn(layout = "canvas") {
  const toast = useToast();
  const navigate = useNavigate();
  return async (preset) => {
    try {
      const { id, name } = await api.post("/api/saved-formats", { preset });
      navigate(addressOf(layout, { kind: "saved", id }), { state: { isNewCopy: true } });
      toast(`Saved as ${name}. You can change this one.`, "success");
    } catch (error) {
      toast(error.message, "error");
    }
  };
}
