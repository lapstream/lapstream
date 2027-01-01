// Whether this browser can do 3D, without loading the 3D library to find out.
function canDo3D() {
  const gl = document.createElement("canvas").getContext("webgl2");
  // A page may have only so many at once, and this one would count until it was cleared away.
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

// Whether the Track page opens `track` (useTrackEditor's) in 3D, which shows it at its best. Not one with no size, as
// 3D would have to ask for it first, nor one with nothing drawn, as 2D is the easier place to begin.
export default function opensIn3D({ size, plan }) {
  return Boolean(size) && plan.obstacles.length + plan.course.length > 0 && canDo3D();
}
