import { useEffect, useState } from "react";
import { gateKey } from "@shared/leaderTrail.mjs";
import { api } from "@/lib/api";
import { lightName } from "./words";

const NONE = {};

// The names of the lights on the gates of the event's course, by gateKey, for showing where they are: none with no
// event. Only read once, as they are chosen on another tab.
export default function useLitGates(eventId) {
  const [lit, setLit] = useState(NONE);
  useEffect(() => {
    if (!eventId) return undefined;
    let live = true;
    api
      .get(`/api/lights?event=${eventId}`)
      .then(({ lights }) => live && setLit(Object.fromEntries(lights.filter(({ place, at }) => place && at).map((light) => [gateKey(light.at), lightName(light)]))))
      // Only an icon: the course can be drawn without it.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [eventId]);
  return lit;
}
