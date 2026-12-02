import { useEffect, useState } from "react";
import useRaceData from "../../hooks/useRaceData";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { api } from "@/lib/api";
import { formatClock } from "@/lib/timeUtils";
import { copyText } from "@/lib/clipboard";
import { lineMark, mergeLines, speechNote, voiceStatus } from "@/lib/commentary";

// The tone classes a line's mark is drawn in.
const MARK_TONES = { provisional: "bg-provisional/10 text-provisional", warn: "bg-warn/10 text-warn" };

// The race commentary as the server writes it (docs/design/race-commentary-log.md), newest
// first: each line's time and kind, so a wrong call can be traced to its moment, with results
// that can still change and corrections marked, and what the voice did with it (the speech feed,
// docs/design/speech-feed.md). The feed carries the latest lines; the whole log of the event
// comes from the server on request, its older lines without the voice's word. Read only.
export default function CommentaryPanel() {
  const { data } = useRaceData();
  const eventId = data?.normalized?.standings?.eventId ?? null;
  const latest = data?.normalized?.derived?.commentary?.lines;
  const speech = data?.normalized?.derived?.speech;
  const decisions = new Map((speech?.lines || []).map((decision) => [decision.id, decision]));
  const [log, setLog] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Another event's log is no use here.
  useEffect(() => {
    setLog(null);
    setError(null);
  }, [eventId]);

  const showAll = async () => {
    setLoading(true);
    setError(null);
    try {
      setLog(await api.get(`/api/events/${eventId}/commentary`));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const lines = mergeLines(latest, log);
  return (
    <Card className="mb-2">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Commentary</CardTitle>
          {eventId !== null && log === null && (
            <Button size="sm" onClick={showAll} disabled={loading}>
              {loading ? "Loading…" : "Show the whole log"}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="text-sm">
        {speech && <VoiceStatus speech={speech} />}
        {error && <div className="mb-2 text-xs text-destructive">Could not load the log: {error}</div>}
        {lines.length ? (
          <ol className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {lines.map((line) => (
              <CommentaryLine key={line.id} line={line} decision={decisions.get(line.id)} />
            ))}
          </ol>
        ) : (
          <div className="text-xs text-faint-foreground">Nothing said yet at this event.</div>
        )}
      </CardContent>
    </Card>
  );
}

// Whether a voice is listening, and where the speech file is, to copy into a tool that watches it.
function VoiceStatus({ speech }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(speech.file))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>{voiceStatus(speech)}</span>
      <span className="min-w-0 truncate" title={speech.file}>
        Speech file: {speech.file}
      </span>
      <Button size="sm" onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

// One line: its time, its words with any mark, and its kind beneath, with what the voice did.
function CommentaryLine({ line, decision }) {
  const mark = lineMark(line.kind);
  const note = speechNote(decision);
  return (
    <li className="grid grid-cols-[auto_1fr] items-baseline gap-x-3">
      <span className="text-xs tabular-nums text-faint-foreground">{formatClock(line.atMs)}</span>
      <div>
        <div>
          {mark && <span className={`mr-2 rounded px-1.5 py-0.5 text-xs ${MARK_TONES[mark.tone]}`}>{mark.label}</span>}
          {line.text}
        </div>
        <div className="text-xs text-faint-foreground">
          {line.kind}
          {note && ` · ${note}`}
        </div>
      </div>
    </li>
  );
}
