import CanvasConfigurator from "./CanvasConfigurator";

// The quad scene's own options only. Which widget sits in which quadrant is decided in
// quad.jsx, not here: one query string cannot mean different things to four widgets sharing it.
export default function QuadConfigurator(props) {
  return <CanvasConfigurator title="Quad Scene" route="quad" {...props} />;
}
