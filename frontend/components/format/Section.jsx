// A titled block of settings.
export default function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-2 rounded-md bg-muted p-2.5">
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      {children}
    </section>
  );
}
