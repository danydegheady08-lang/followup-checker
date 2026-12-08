# Follow-up Checker

Paste the notes you typed after a call and the follow-up email you're about to send. The checker flags anything the email states that the notes never gave.

It is built for recruiters and anyone else who writes a follow-up after every call, by hand or with AI. It runs in the browser, offline, with no API key. Every rule is plain code in [`checker.js`](checker.js).

## What it catches

| Rule | Example |
| --- | --- |
| Unstated number | Notes say `4k`, email says `£4,500` |
| Unstated currency | Notes say `60k`, email says `£60,000` |
| Wrong weekday | Email says `Wednesday 3 December` (3 Dec 2026 is a Thursday) |
| Unknown addressee | Email opens `Hi Sander,` but nobody called Sander is in the notes |
| Unknown name in the body | Email says `I've spoken to Sander` but Sander is not in the notes |
| Exclusion broken | Notes say `NOT Fintrix`, email says `I'll start with Fintrix` |
| Guess stated as fact | Notes say `Martin?`, email says `Martin will interview you` |
| No next step | No question, date or time in the email |
| Too long | Over 200 words |

Equivalent formats are treated as the same: `4k`, `4,000` and `€4,000` match, and so do `150-170k` and `150,000 to 170,000`. Dates in January written in December roll into the next year.

## Use it

Open `index.html` in a browser, or use the hosted version on GitHub Pages. Click **Load an example** to see it catch four mistakes in one email.

## Run the tests

```
node --test
```

Node 18 or later. No dependencies.

## Why

The follow-up after a call is where details go wrong: a currency nobody said, a date on the wrong day, a guessed name written as fact. These are the same mistakes I found when testing AI-written recaps in [calldebrief-evals](https://github.com/danydegheady08-lang/calldebrief-evals). This tool turns those checks into something anyone can use on their own emails.

## Limits

- It checks that facts are backed by the notes, not that the email is well written.
- Names in the body are caught when a cue marks them as a person (Mrs, Dr, "speak to", "will"); a bare name in the middle of a sentence can still slip through.
- Rules are English-only for now.

## Roadmap

- [ ] Relative dates: "by Wednesday" in the notes resolved against the call date and checked against the email
- [x] Exclusions: "NOT Fintrix" in the notes must not appear positively in the email
- [x] Names in the body, not just the greeting
- [ ] Phone numbers and email addresses that differ from the notes
- [ ] Highlight the flagged words inside the email
- [ ] Copy a clean report to the clipboard
- [ ] German and Dutch date formats
- [ ] A small set of example note and email pairs to try

## License

MIT
