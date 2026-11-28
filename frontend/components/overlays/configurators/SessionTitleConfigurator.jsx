import CanvasConfigurator from "./CanvasConfigurator";

// The session title's options: only the canvas chrome. The title has none of its own -- every
// line drops out when the data behind it is missing, which is what a title block wants.
export default function SessionTitleConfigurator(props) {
  return <CanvasConfigurator title="Session Title" route="solo/session-title" {...props} />;
}
