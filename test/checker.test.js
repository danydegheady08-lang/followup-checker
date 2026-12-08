const test = require("node:test");
const assert = require("node:assert");
const { check, numbers, currencies, datedMentions, guesses, exclusions, bodyNames } = require("../checker.js");

const NOTES = `Call with Lotte, 1 Dec. Senior AE, wants min base 4k/month EUR.
Happy for us to send to up to 3 clients. NOT Fintrix (ex-employer).
Next: send 2 roles by Wednesday. Hiring manager at Novabank: Martin?`;

const GOOD = `Hi Lotte,

Thanks for the call today. You're looking for a minimum base of €4,000 a month, and I'll put you forward to up to 3 clients, not Fintrix.

I'll send two roles by Wednesday 2 December. Could you confirm the hiring manager at Novabank is Martin?

Best, Dany`;

const ids = (r) => r.flags.map((f) => f.rule);

test("a correct email has no errors", () => {
  const r = check({ notes: NOTES, email: GOOD, callDate: "2026-12-01" });
  assert.deepStrictEqual(r.flags.filter((f) => f.severity === "error"), []);
  assert.strictEqual(r.score, 100);
});

test("a number the notes never gave is flagged", () => {
  const r = check({ notes: NOTES, email: GOOD.replace("€4,000", "€4,500"), callDate: "2026-12-01" });
  assert.ok(ids(r).includes("unstated-number"));
});

test("equivalent formats are not flagged: 4k equals 4,000", () => {
  assert.ok(numbers("4k").has(4000));
  assert.ok(numbers("€4,000").has(4000));
  const r = numbers("150-170k");
  assert.ok(r.has(150000) && r.has(170000));
  assert.ok(numbers("1.5m").has(1500000));
});

test("a currency the notes never named is flagged", () => {
  const r = check({ notes: NOTES, email: GOOD.replace("€4,000", "£4,000"), callDate: "2026-12-01" });
  assert.ok(ids(r).includes("unstated-currency"));
});

test("currency words and codes count", () => {
  assert.deepStrictEqual([...currencies("60,000 pounds")], ["GBP"]);
  assert.deepStrictEqual([...currencies("EUR 4,000 or 40 dollars")].sort(), ["EUR", "USD"]);
  assert.strictEqual(currencies("4k base").size, 0);
});

test("a weekday that does not match its date is flagged", () => {
  const r = check({ notes: NOTES, email: GOOD.replace("Wednesday 2 December", "Wednesday 3 December"), callDate: "2026-12-01" });
  assert.ok(ids(r).includes("wrong-weekday"));
});

test("January written in December rolls into next year", () => {
  const [d] = datedMentions("Thursday 7 January", new Date(Date.UTC(2026, 11, 1)));
  assert.strictEqual(d.date.getUTCFullYear(), 2027);
  assert.strictEqual(d.date.getUTCDay(), 4); // 7 Jan 2027 is a Thursday
});

test("an addressee not in the notes is flagged", () => {
  const r = check({ notes: NOTES, email: GOOD.replace("Hi Lotte,", "Hi Sander,"), callDate: "2026-12-01" });
  assert.ok(ids(r).includes("unknown-addressee"));
});

test("titles in the greeting are ignored", () => {
  const r = check({ notes: "Call with Dr Shah about the radiographer role.", email: "Dear Dr Shah,\nThanks. Can we speak Monday?" });
  assert.ok(!ids(r).includes("unknown-addressee"));
});

test("a guess stated as fact is flagged, a guess with a confirmation request is not", () => {
  assert.deepStrictEqual(guesses("Hiring manager: Martin?"), ["Martin"]);
  const bad = GOOD.replace("Could you confirm the hiring manager at Novabank is Martin?", "Martin, the hiring manager at Novabank, will interview you.");
  assert.ok(ids(check({ notes: NOTES, email: bad, callDate: "2026-12-01" })).includes("guess-as-fact"));
  assert.ok(!ids(check({ notes: NOTES, email: GOOD, callDate: "2026-12-01" })).includes("guess-as-fact"));
});

test("an email with no next step is warned", () => {
  const r = check({ notes: "Call with Lotte.", email: "Hi Lotte,\nThanks for the call. Speak soon." });
  assert.ok(ids(r).includes("no-next-step"));
});

test("a long email and an em dash are reported", () => {
  const long = "Hi Lotte,\n" + "word ".repeat(210) + "— Can we talk Monday?";
  const r = check({ notes: "Call with Lotte.", email: long });
  assert.ok(ids(r).includes("long") && ids(r).includes("em-dash"));
});

test("an empty email is an error", () => {
  assert.strictEqual(check({ notes: NOTES, email: "  " }).score, 0);
});

test("exclusions are read from the notes", () => {
  assert.deepStrictEqual(exclusions(NOTES), ["Fintrix"]);
  assert.deepStrictEqual(exclusions("Open to most firms, avoid Novabank and no Acme Ltd."), ["Novabank", "Acme Ltd"]);
  assert.deepStrictEqual(exclusions("Call with Lotte."), []);
});

test("an excluded company named positively is flagged", () => {
  const email = GOOD.replace("not Fintrix", "starting with Fintrix");
  const r = check({ notes: NOTES, email, callDate: "2026-12-01" });
  assert.ok(ids(r).includes("exclusion-broken"));
});

test("an excluded company named with a negation is not flagged", () => {
  for (const phrase of ["not Fintrix", "except Fintrix", "other than Fintrix"]) {
    const r = check({ notes: NOTES, email: GOOD.replace("not Fintrix", phrase), callDate: "2026-12-01" });
    assert.ok(!ids(r).includes("exclusion-broken"), phrase);
  }
});

test("names in the body are read from cues", () => {
  assert.deepStrictEqual(bodyNames("Hi Lotte,\nI spoke to Sander and Mrs Hughes. Martin will call you."), ["Sander", "Hughes", "Martin"]);
  assert.deepStrictEqual(bodyNames("Hi Lotte,\nSee you on Monday. Thanks for the call."), []);
});

test("a person in the body who is not in the notes is flagged", () => {
  const email = GOOD.replace("I'll send two roles", "I've spoken to Sander, and I'll send two roles");
  const r = check({ notes: NOTES, email, callDate: "2026-12-01" });
  assert.ok(ids(r).includes("unknown-name"));
});

test("a person in the body who is in the notes is not flagged", () => {
  const email = GOOD.replace("I'll send two roles", "I'll speak to Martin, and I'll send two roles");
  const r = check({ notes: NOTES, email, callDate: "2026-12-01" });
  assert.ok(!ids(r).includes("unknown-name"));
});
