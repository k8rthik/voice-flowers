# Voice flowers

Talk for twenty seconds and grow the one flower that belongs to your voice.

As you talk, your voice draws a ribbon of silk around the flower, clockwise from the top. It moves outward as your pitch
rises and opens as you get louder. It never breaks: in a pause it gathers to a single hair and drifts home. After
twenty seconds of talking the circle closes, running into the place it began. Play the
recording back and the flower takes on the way each phrase is spoken too. A breathy moment frays it, a rushed one winds
it round, and it eases home in the pauses.

Recordings are analysed in the browser and never leave it.

## The gallery

Anyone can add their flower with one tap, and nothing is added unless they do. What is sent is nine whole numbers: the
five traits and four for the fingerprint, which are enough to draw the flower and far too few to recognize a voice.

A voice has one flower. The full voiceprint is remembered only in the browser it was recorded in, where it is compared
with the next recording, so the same voice is shown its old and new flowers side by side to choose from, and a friend on the same phone gets their own. A
voice on a new device cannot be recognized, because that would mean keeping voiceprints.

The gallery drifts by itself in rows that loop: one row for up to six flowers, a second and a third as more arrive
(`lanes.ts`). Opening a flower shows its traits.

The page expects `/api/voice-flowers` on the site that serves it: `GET ?before=` lists, `POST { shape }` adds and returns
`{ id, key }`, `PUT { id, key, shape }` replaces, and `DELETE { id, key }` removes. Every reply is
`{ success, data, error }`. In development it is passed on to a site running at `localhost:3000`.

## Looking around it

Drag to turn, and scroll or pinch to come closer to that spot. Drag with the right button, with Shift or with two fingers
to move, and twist two fingers to roll. On a keyboard, arrows turn, Shift and arrows move, `+` and `-` zoom and `0`
resets. The view stays where it is left (`view.ts` has the arithmetic, `orbit.ts` the hands).

## What shapes a flower

There are no types of flower. Each one is a position in a single continuous space, so two similar voices always grow
similar flowers, and very different ones can look like a trillium, a lily, a pinwheel or a sea anemone.

Each trait carries one idea, and moves several levers together to express it.

| What you hear | The idea | What moves |
| --- | --- | --- |
| Pitch: low to high | Few and grand to many and fine | Petal count, width, layers |
| Tone: round to bright | Bowl to star to trumpet | How petals arc, their tips, the viewing angle |
| Breath: clear to airy | Whole to dissolving | Petals fray into glowing threads, from the tips down. Never blur: every voice is equally sharp |
| Pace: slow to quick | Still to wound up | Sweep, how tightly layers pack |
| Melody: level to sing-song | Even to unruly | Rippled edges, uneven lengths |
| Fingerprint: 256 numbers that identify a speaker | Your colouring | Both colours, the crown of stamens, pleats |

`web/src/form.ts` holds the whole mapping. Two rules keep it from making anything ugly:

- Every trait follows a path through shapes tuned by eye, never a straight line between two extremes.
- Where two traits would collide, one limits the other. More petals are narrower, folded-back petals are wound less, and
  broad petals ripple less.

At rest a flower shows the average. While a recording plays, `driftOf` compares the last phrase or so with that average
and `inTheMoment` moves the voice along the same paths. Colours and petal count hold still, though a folded-back
flower lets its inner rings fade.

## Taking the microphone out

A different microphone can change how bright a voice measures almost as much as a different person does. Three things help:

- Pitch is found on a flattened spectrum, so a microphone that favours some frequencies cannot shift it.
- `simulate.ts` plays reference voices through made-up microphones, noise and echo. `population.ts` learns from that what
  a clean recording would have measured, using the voiceprint, which was trained to ignore microphones.
- Colours are read from the part of the fingerprint that the traits do not already explain, so they never repeat the pitch.

It reduces the effect of the microphone. It does not remove it.

## Run it

In `web/`: `npm install`, then `npx vite --port 5199`.

| Page | What it is |
| --- | --- |
| `/` | Record a voice and grow its flower |
| `/?flower=someone` | A finished flower with its recording |
| `/choose.html` | Pick which recording a flower moves to (private) |
| `/compare.html` | Why two voices make different flowers (private) |

The last two read who to show from `data/voices/people.json`: `[{ "slug": "someone", "name": "Someone" }, ...]`.

"Share" makes a close-up with the five traits drawn underneath (`web/src/poster.ts`), to send, copy or save. Its link holds
the nine numbers that draw the flower after a `#`, which browsers never send to a server (`web/src/link.ts`).

`npm test` runs the tests. `node scripts/proof.ts` checks that a person keeps the same flower.

## Flowers from an archive

Run these in `web/`. Everything they write is private and ignored by git.

```sh
node scripts/measure.ts capture <thread folder>          # measure every recording
node scripts/grow.ts <thread folder> <speaker> someone      # grow the flower, offer 12 recordings
node scripts/pack.ts someone --note 3                       # choose one, for this machine only
node scripts/keepsakes.ts someone --film                    # photos and a film
node scripts/blend.ts both <speaker> <speaker>           # one flower halfway between several people
```

## Publish

The site serves `public/voice-flowers`, and needs this in `next.config.mjs`:

```js
async rewrites() {
  return [{ source: "/voice-flowers", destination: "/voice-flowers/index.html" }];
}
```

```sh
node scripts/publish.ts <site folder>
FLOWER_PASSCODE='...' node scripts/pack.ts someone --note 3 --to <site folder>/public/voice-flowers/flowers
```

A published flower must be sealed: its voice, line and recording are encrypted, and the file has a random name.
Anyone who gets the file can try to guess the passcode, so use a few words.

## Reference voices

`src/population.json` holds only averages and directions, no recordings. To rebuild it, which changes every flower,
run these. Each version of the analyser keeps its own measurements, so old and new never mix:

```sh
scripts/fetch-meetings.sh ../data/reference/ami
node scripts/measure.ts meetings ../data/reference/ami
node scripts/measure.ts librispeech <LibriSpeech with dev-clean and test-clean>
node scripts/simulate.ts ../data/reference/ami <the same LibriSpeech folder>
node scripts/population.ts
```

## Credits

- Voiceprint: [WeSpeaker ResNet34-LM](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM), CC BY 4.0, in the
  [quantised ONNX version](https://huggingface.co/onnx-community/wespeaker-voxceleb-resnet34-LM).
- Reference voices: [AMI Meeting Corpus](https://groups.inf.ed.ac.uk/ami/corpus/) and [LibriSpeech](https://www.openslr.org/12), both CC BY 4.0.
- Pitch follows Boersma (1993), the method used by Praat.
