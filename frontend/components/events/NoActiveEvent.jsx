import { Link } from "react-router-dom";

// What a page that is about the active event says when there is none.
export default function NoActiveEvent() {
  return (
    <>
      There&apos;s no active event. Make one active in{" "}
      <Link to="/events/all" className="text-link hover:underline">
        All events
      </Link>
      .
    </>
  );
}
