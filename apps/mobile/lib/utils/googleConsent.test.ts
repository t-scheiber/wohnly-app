import test from "node:test";
import assert from "node:assert/strict";
import { googleMode } from "./googleConsent";
import { hasModal, modalOpened, subscribeToModals } from "./bannerVisibility";

const allowed = {
  consent: (id: number) => [1, 3, 4].includes(id),
  interest: (id: number) => [2, 7, 9, 10].includes(id),
  vendorConsent: true,
  vendorInterest: true,
  restriction: () => undefined,
};

test("personalization requires both choices and platform permission", () => {
  assert.equal(googleMode(allowed, true), "personalized");
  assert.equal(googleMode(allowed, false), "nonpersonalized");
  for (const id of [3, 4]) {
    assert.equal(googleMode({ ...allowed, consent: n => n !== id }, true), "nonpersonalized");
    assert.equal(googleMode({ ...allowed, restriction: n => n === id ? 0 : undefined }, true), "nonpersonalized");
  }
});

test("Google must have storage and the applicable basis for each flexible purpose", () => {
  assert.equal(googleMode({ ...allowed, vendorConsent: false }, true), "local");
  assert.equal(googleMode({ ...allowed, consent: id => id !== 1 }, true), "local");
  assert.equal(googleMode({ ...allowed, vendorInterest: false, consent: () => true }, true), "local");
  for (const id of [2, 7, 9, 10]) {
    for (const rule of [0, 1, 2, undefined, 7]) {
      const restriction = (n: number) => n === id ? rule : undefined;
      const interest = (n: number) => n !== id;
      assert.equal(googleMode({ ...allowed, interest, restriction }, true), "local");
      assert.equal(googleMode({ ...allowed, interest, restriction, consent: () => true }, false),
        rule === 1 ? "nonpersonalized" : "local");
    }
  }
});

test("overlapping app dialogs keep both types of banner hidden", () => {
  const values: boolean[] = [];
  const unsubscribe = subscribeToModals(() => values.push(hasModal()));
  const first = modalOpened();
  const second = modalOpened();
  first();
  second();
  unsubscribe();
  assert.deepEqual(values, [true, true, true, false]);
});
