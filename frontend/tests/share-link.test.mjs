import { strict as assert } from "node:assert";
import { test } from "node:test";
import { decodeListingId, encodeListingId } from "../app/share-link.ts";

test("short links round-trip listing UUIDs without collisions or padding", () => {
  for (const id of ["00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "4f49e0aa-b422-49b1-9ae4-c8c040553a75"]) {
    const code = encodeListingId(id);
    assert.match(code, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(decodeListingId(code), id);
    assert.equal(encodeListingId(id.toUpperCase()), code);
  }
});

test("invalid and non-canonical short links are rejected", () => {
  for (const code of ["", "not-a-code", "AAAAAAAAAAAAAAAAAAAAA!", "AAAAAAAAAAAAAAAAAAAAAB", "AAAAAAAAAAAAAAAAAAAAAAA"]) {
    assert.equal(decodeListingId(code), null);
  }
  assert.throws(() => encodeListingId("invalid"));
});
