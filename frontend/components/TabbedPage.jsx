import { Navigate, useParams } from "react-router-dom";
import AdminLayout from "./AdminLayout";
import { ViewSwitch } from "./ui/view-switch";

// An admin page whose views are tabs heading one surface, each at an address of its own: `base`
// for the first, `${base}/<key>` for the rest, read from the route's `:view?`. `views` are
// [key, tab's name, the view's component, and optionally what follows the name (a CountBadge)];
// the first's key is "". An address it doesn't know opens the first. `active` is the top bar's
// page, `label` names the tabs for screen readers.
export default function TabbedPage({ active, label, base, views }) {
  const { view = "" } = useParams();
  const shown = views.find(([key]) => key === view);
  if (!shown) return <Navigate to={base} replace />;
  const Content = shown[2];
  return (
    <AdminLayout active={active}>
      <section className="rounded-lg bg-card">
        <ViewSwitch look="attached" label={label} views={views.map(([key, name, , after]) => [key ? `${base}/${key}` : base, name, after])} />
        <div className="p-4">
          <Content />
        </div>
      </section>
    </AdminLayout>
  );
}
