import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { useToast } from "../Toast";
import { Button } from "../ui/button";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

// The addresses another computer can open this page's site at: the one it was opened at, unless that only works
// on the server's computer, whose own on the network the server then gives.
function useSiteAddresses() {
  const { protocol, hostname, port, origin } = window.location;
  const isLocal = LOCAL.includes(hostname);
  const [hosts, setHosts] = useState([]);
  useEffect(() => {
    if (!isLocal) return;
    api
      .get("/api/network-addresses")
      .then(setHosts)
      .catch(() => {}); // Without one there is nothing to offer, and the rest of the page works.
  }, [isLocal]);
  return isLocal ? hosts.map((host) => `${protocol}//${host}${port ? `:${port}` : ""}`) : [origin];
}

// For OBS on another computer: the overlays' index (src/pages/overlay-index.jsx), to open there. Nothing while
// the server's computer is on no network.
export default function OverlayIndexLink() {
  const toast = useToast();
  const addresses = useSiteAddresses().map((site) => `${site}/overlay/`);
  if (!addresses.length) return null;

  const copy = async (address) => {
    if (await copyText(address)) toast("Copied to clipboard", "success");
  };
  return (
    <div className="mb-5 rounded-lg bg-muted p-3 text-sm">
      <p>
        <span className="font-semibold">Using OBS on another computer?</span> Open this address in a browser there. It has
        all the graphics below, ready to copy, and doesn&apos;t need a sign-in.
        {addresses.length > 1 && " The computer that runs Lapstream is on more than one network, so if one address doesn't open, try the next."}
      </p>
      {addresses.map((address) => (
        <div key={address} className="mt-2 flex flex-wrap items-center gap-3">
          <span className="font-mono text-[13px]">{address}</span>
          <Button size="sm" onClick={() => copy(address)}>
            Copy
          </Button>
        </div>
      ))}
    </div>
  );
}
