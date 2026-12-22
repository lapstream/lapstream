# Commentary

Lapstream writes a commentary as the races are flown, one sentence at a time:

> Qualifying, Heat 2 of 4: Havoc, Kestrel, Bandit and Ember are away

> 1:24.7 over 3 laps in a row for Havoc, the best of the event

It is useful at an event where nobody is free to talk on the stream. You can show it as text, have a computer voice read it out, or do both.

You don't need to turn it on. It covers the start of each race, changes of lead, records and personal bests, the result, where the pilots go next, and who is up after that. It only says what the
timing can show, so it never says that someone has crashed. It might say that a pilot "has dropped off their usual pace".

## Show it as text {#ticker}

Add the **Commentary Ticker** from the **Broadcast** page to your scene, as with [any other overlay](./#add). It draws along the bottom of the screen.

- **Lines shown** is either the newest line, or the newest and the two before it.
- **Clear after (seconds)** is how long a line stays when nothing new is said. It is 20 seconds unless you change it, and 0 keeps the line there until the next one.

## Check what has been said {#log}

On the **Broadcast** page, click **Commentary**. The newest line is at the top. **Show the whole log** brings back everything from the event, which is handy for writing a report afterwards.

![The Commentary tab, with the newest line at the top](/images/commentary-log.png){width=690}

Some lines have a mark:

- **Provisional** is a result that could still change.
- **Under review** is a result that is waiting for the head judge.
- **Correction** is a line that puts an earlier one right, for example after a penalty.

If a voice is connected, a small note under each line says what the voice did with it. **Not said: too old by its turn** is normal in a busy race. The voice skips a line rather than talk about something that
happened a while ago.

## Help the voice with names {#names}

A computer voice often gets callsigns wrong. You can write a name as it should sound, and the voice uses that. The overlays still show the normal name.

- **For a pilot,** click **Roster**, open the pilot, and fill in **Say it as**. For example, a pilot called SUP3RN0VA could be "Super Nova".
- **For the event,** click **Events**, choose your event, and open **Details**. You can do the same for its name, its organiser and its location, which are read out when the voice welcomes everyone.

## Have it read out {#voice}

The voice is a separate program, and it isn't part of the Lapstream installer. Setting it up means typing a few commands and downloading about 2 GB, so do it at home, well before the event.

1. Install [Python](https://www.python.org/downloads/) 3.11 or later.
2. Get the **voice** folder from [Lapstream's page on GitHub](https://github.com/lapstream/lapstream). Click **Code**, then **Download ZIP**, and unpack it.
3. Open PowerShell in the **voice** folder, and run these two commands. The second one takes a while.

   ```
   python -m venv .venv
   .venv\Scripts\python -m pip install -r requirements-pocket.txt
   ```

4. Choose where the sound goes, [as described below](#voice-sound).
5. Open Lapstream and click **Start**, then run the voice:

   ```
   .venv\Scripts\python voice.py
   ```

The first time, it downloads the voice itself, so do this once before you go anywhere with a poor internet connection. When it is ready, it says "The commentary voice is ready." The **Commentary** tab then shows **Voice: 1 listening**.

Next time, you only need the last command. Leave its window open for as long as you want the commentary. If Lapstream restarts, the voice connects again by itself.

If the voice runs on a different computer from Lapstream, open `config.toml` in the voice folder with Notepad. In the line that starts with `server`, replace `localhost` with the main computer's address, and
keep `:3001` at the end.

### Choose where the sound goes {#voice-sound}

This is the `device` line under `[output]` in `config.toml`. Close the voice and start it again after you change it.

- **`"default"`** plays through the computer's speakers, which suits a venue's sound system.
- **`"page"`** sends the sound to OBS, which suits a stream:
  1. In OBS, add a **Browser** source with the address `http://localhost:3020`. If the voice is on another computer, use that computer's name in place of `localhost`.
  2. Tick **Control audio via OBS** in the source's properties. The voice then has its own volume control in OBS.

  The source is blank, because it is only there for the sound.

The sound goes to one place or the other, not both.

### Use a different voice program {#speech-file}

Lapstream also writes each line into a small text file, one line at a time, for other programs that can read a file aloud. The **Commentary** tab shows where the file is, with a **Copy** button beside it.
