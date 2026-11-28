// Where the server is, "http://host:port", for the media a page loads straight from it
// (headshots, logos, overlay CSS, recordings). API calls don't use it: they go to the page's
// own origin (lib/api.js). Pages are served on 3000 and the server listens on 3001; a page
// served from any other port is taken to be served alongside the server and asks its own
// port. VITE_SERVER_PORT overrides the port. The protocol follows the page's, so a page loaded
// over https asks over https.
export function serverOrigin() {
  const { protocol, hostname, port } = window.location;
  const serverPort = import.meta.env.VITE_SERVER_PORT || (port && port !== "3000" ? port : "3001");
  return `${protocol}//${hostname}:${serverPort}`;
}
