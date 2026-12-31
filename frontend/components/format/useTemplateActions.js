import { useNavigate } from "react-router-dom";
import { useToast } from "../Toast";
import { addressOf } from "./formatAddress";
import { api } from "@/lib/api";

const TEMPLATES = "/api/format-templates";

// What the Format page does with templates from outside the library window: copying the built-in format on screen, opening a
// new copy ready to edit, on the view `layout`, and saving an event's format, which answers as FormatMenu.jsx has it.
export default function useTemplateActions(layout) {
  const toast = useToast();
  const navigate = useNavigate();
  const openCopy = (id) => navigate(addressOf(layout, { kind: "template", id }), { state: { isNewCopy: true } });
  const copyBuiltIn = async (preset) => {
    try {
      openCopy((await api.post(TEMPLATES, { preset })).id);
      toast("Saved as a template of your own", "success");
    } catch (error) {
      toast(error.message, "error");
    }
  };
  const saveToLibrary = async (eventId, name, replace) => {
    try {
      await api.post(TEMPLATES, { eventId, name, replace });
      toast(`Saved ${name.trim()} to the library`, "success");
      return "saved";
    } catch (error) {
      if (error.code === "DUPLICATE") return "taken";
      toast(error.message, "error");
      return null;
    }
  };
  return { openCopy, copyBuiltIn, saveToLibrary };
}
