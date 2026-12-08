/*
 * Follow-up Checker: compares a follow-up email with the call notes it was written from and flags
 * anything the email states that the notes never gave. Runs offline in the browser or in Node.
 * No AI, no network: every check is a plain rule you can read below.
 */
(function (root) {
  "use strict";

  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december"];
  const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const CURRENCY = {
    GBP: /£|\bGBP\b|\bpounds?\b|\bsterling\b/i,
    EUR: /€|\bEUR\b|\beuros?\b/i,
    USD: /\$|\bUSD\b|\bdollars?\b/i,
  };
  const HEDGE = /\b(confirm|check|correct|right\?|is that right|can you let me know|could you let me know)\b/i;
  const GREETING = /^\s*(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b[ \t]*([^\n,!:]*)/im;
  const EM_DASH = "\u2014";
  const EXCLUDE = /\b(?:not|NOT|Not|no|never|avoid|Avoid|exclude|Exclude|excluding|except|Except)\s+([A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*)*)/g;
  const NAME_CUE = /\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+([A-Z][a-z]+)|\b(?:with|to|from|ask for|speak to|spoke to|spoken to|contact|meet|met)\s+([A-Z][a-z]+)\b|\b([A-Z][a-z]+)\s+(?:will|said|mentioned|confirmed|asked|is happy|is looking)\b/g;
  const NOT_NAMES = new Set(["I", "We", "You", "They", "He", "She", "It", "The", "This", "That", "Our", "Your", "My", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "Thanks", "Thank", "Best", "Hi", "Hello", "Dear", "Christmas", "Easter"]);
  const NEGATION = /\b(?:not|no|never|except|excluding|exclude|avoid|apart from|other than|outside of|won't|will not|leave out|leaving out|skip)\b/i;

  /** Numbers as plain values: '4k' -> 4000, '1.5m' -> 1500000, '£60,000' -> 60000, '150-170k' -> 150000 and 170000. */
  function numbers(text) {
    const found = new Set();
    const t = text.replace(/(\d),(?=\d{3}\b)/g, "$1");
    const range = /(\d+(?:\.\d+)?)\s?[-–]\s?(\d+(?:\.\d+)?)\s?([km])\b/gi;
    let m;
    const consumed = [];
    while ((m = range.exec(t))) {
      const mult = m[3].toLowerCase() === "k" ? 1e3 : 1e6;
      found.add(round(parseFloat(m[1]) * mult));
      found.add(round(parseFloat(m[2]) * mult));
      consumed.push([m.index, m.index + m[0].length]);
    }
    const single = /(?<![\w.])(\d+(?:\.\d+)?)\s?(k|m|million|thousand)?\b/gi;
    while ((m = single.exec(t))) {
      if (consumed.some(([a, b]) => m.index >= a && m.index < b)) continue;
      const unit = (m[2] || "").toLowerCase();
      const mult = unit === "k" || unit === "thousand" ? 1e3 : unit === "m" || unit === "million" ? 1e6 : 1;
      found.add(round(parseFloat(m[1]) * mult));
    }
    return found;
  }

  function round(x) {
    return Math.round(x * 100) / 100;
  }

  function currencies(text) {
    return new Set(Object.keys(CURRENCY).filter((c) => CURRENCY[c].test(text)));
  }

  /** Dates written as 'Wednesday 9 December' or '9 December' (year taken from the call date). */
  function datedMentions(text, callDate) {
    const out = [];
    const re = new RegExp(`(?:\\b(${WEEKDAYS.join("|")}),?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join("|")})`, "gi");
    let m;
    while ((m = re.exec(text))) {
      const day = parseInt(m[2], 10);
      const month = MONTHS.indexOf(m[3].toLowerCase());
      let year = callDate ? callDate.getUTCFullYear() : new Date().getUTCFullYear();
      if (callDate && month < callDate.getUTCMonth() - 6) year += 1; // 'January' written in December
      const d = new Date(Date.UTC(year, month, day));
      out.push({ text: m[0], weekday: m[1] ? m[1].toLowerCase() : null, date: d });
    }
    return out;
  }

  function parseCallDate(s) {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  }

  /** Words written with a question mark in the notes ('Martin?') are guesses. */
  function guesses(notes) {
    const out = [];
    const re = /\b([A-Z][a-z]+|\d[\w.,]*)\s*\?/g;
    let m;
    while ((m = re.exec(notes))) out.push(m[1]);
    return out;
  }

  /** Names the email puts in the body: 'Mrs Hughes', 'speak to Martin', 'Sander will'. */
  function bodyNames(email) {
    const body = email.replace(GREETING, "");
    const out = new Set();
    let m;
    NAME_CUE.lastIndex = 0;
    while ((m = NAME_CUE.exec(body))) {
      const n = m[1] || m[2] || m[3];
      if (n && !NOT_NAMES.has(n)) out.add(n);
    }
    return [...out];
  }

  /** Names the notes rule out: 'NOT Fintrix', 'no Acme Ltd', 'avoid Novabank'. */
  function exclusions(notes) {
    const out = new Set();
    let m;
    EXCLUDE.lastIndex = 0;
    while ((m = EXCLUDE.exec(notes))) out.add(m[1].trim());
    return [...out];
  }

  function sentences(text) {
    return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  }

  function check({ notes = "", email = "", callDate = "" } = {}) {
    const flags = [];
    const add = (severity, rule, message) => flags.push({ severity, rule, message });
    const call = parseCallDate(callDate);

    if (!email.trim()) {
      add("error", "empty", "The email is empty.");
      return { flags, score: 0 };
    }

    // 1. Numbers in the email that the notes never gave.
    const noteNums = numbers(notes);
    const dateNums = new Set(datedMentions(email, call).map((d) => d.date.getUTCDate()));
    for (const n of numbers(email)) {
      if (noteNums.has(n) || dateNums.has(n)) continue;
      if (n >= 1900 && n <= 2100) continue; // years
      add("error", "unstated-number", `The email says ${n.toLocaleString("en-GB")} but the notes never give that number.`);
    }

    // 2. Currency the notes never named.
    const noteCur = currencies(notes);
    for (const c of currencies(email)) {
      if (!noteCur.has(c)) add("error", "unstated-currency", `The email uses ${c} but the notes never name a currency like that. A bare '60k' is not pounds until someone says so.`);
    }

    // 3. Weekday and date that do not match.
    for (const d of datedMentions(email, call)) {
      if (d.weekday && WEEKDAYS[d.date.getUTCDay()] !== d.weekday) {
        add("error", "wrong-weekday", `"${d.text}" is wrong: that date is a ${cap(WEEKDAYS[d.date.getUTCDay()])}.`);
      }
      if (call && d.date < call) add("warning", "date-in-past", `"${d.text}" is before the call date.`);
    }

    // 4. The greeting name must appear in the notes.
    const g = GREETING.exec(email);
    if (!g) {
      add("warning", "no-greeting", "No greeting found. Who is this email to?");
    } else {
      const names = g[1].split(/\s+|,|\band\b|&/).map((w) => w.trim()).filter((w) => /^[A-Z][a-z]+$/.test(w) && !/^(Dr|Mr|Mrs|Ms|Miss|Team|All|There)$/.test(w));
      for (const name of names) {
        if (!new RegExp(`\\b${name}\\b`, "i").test(notes)) add("error", "unknown-addressee", `The email is addressed to ${name}, who is not in the notes.`);
      }
    }

    // 4b. A person named in the body that the notes never mention.
    for (const name of bodyNames(email)) {
      if (!new RegExp(`\\b${escape(name)}\\b`, "i").test(notes)) {
        add("error", "unknown-name", `The email mentions ${name}, who is not in the notes.`);
      }
    }

    // 5. A guess in the notes ('Martin?') stated as a fact in the email.
    for (const guess of guesses(notes)) {
      for (const s of sentences(email)) {
        if (new RegExp(`\\b${escape(guess)}\\b`).test(s) && !HEDGE.test(s)) {
          add("error", "guess-as-fact", `The notes say "${guess}?" (a guess) but the email states it as fact: "${s}"`);
        }
      }
    }

    // 6. A name the notes rule out ('NOT Fintrix') written without a negation in the email.
    for (const name of exclusions(notes)) {
      const re = new RegExp(`\\b${escape(name)}\\b`, "i");
      for (const sent of sentences(email)) {
        const m = re.exec(sent);
        if (m && !NEGATION.test(sent.slice(0, m.index))) {
          add("error", "exclusion-broken", `The notes rule out ${name}, but the email mentions it without saying so: "${sent}"`);
        }
      }
    }

    // 7. A next step: a question, a date, or a time.
    if (!/\?/.test(email) && !datedMentions(email, call).length && !/\b(tomorrow|monday|tuesday|wednesday|thursday|friday|next week|\d{1,2}(:\d{2})?\s?(am|pm))\b/i.test(email)) {
      add("warning", "no-next-step", "No question, date or time: the reader does not know what happens next.");
    }

    // 8. Style.
    const words = email.trim().split(/\s+/).length;
    if (words > 200) add("warning", "long", `${words} words. Most people read follow-ups on a phone: aim for under 150.`);
    if (email.includes(EM_DASH)) add("info", "em-dash", "Contains an em dash.");

    const errors = flags.filter((f) => f.severity === "error").length;
    const warnings = flags.filter((f) => f.severity === "warning").length;
    return { flags, score: Math.max(0, 100 - errors * 20 - warnings * 5) };
  }

  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function escape(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const api = { check, numbers, currencies, datedMentions, guesses, exclusions, bodyNames };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FollowupChecker = api;
})(typeof window !== "undefined" ? window : globalThis);
