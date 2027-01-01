import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import AllEvents from "../../components/events/AllEvents";

// The All events page (docs/design/dashboard-and-navigation.md, "All events").
function AllEventsContent() {
  const toast = useToast();
  return (
    <AdminLayout active="events" fill>
      <AllEvents toast={toast} />
    </AdminLayout>
  );
}

export default function AllEventsPage() {
  return (
    <ToastProvider>
      <AllEventsContent />
    </ToastProvider>
  );
}
