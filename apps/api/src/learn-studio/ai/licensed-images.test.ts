import test from "node:test";
import assert from "node:assert/strict";
import { parseCommonsImage, verifiedImageLicense } from "./licensed-images.js";

test("accepts explicit public domain/CC0 and attributed CC BY but not unknown, NC, ND, SA or misleading metadata", () => {
  assert.equal(verifiedImageLicense("Public domain", "", "", "https://commons.wikimedia.org/wiki/File:test.jpg")?.license, "Public domain");
  assert.ok(verifiedImageLicense("CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/", "", "https://commons.wikimedia.org/wiki/File:test.jpg"));
  assert.ok(verifiedImageLicense("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", "Author", "https://commons.wikimedia.org/wiki/File:test.jpg"));
  for (const label of ["", "Fair use", "CC BY-SA 4.0", "CC BY-NC 4.0", "CC BY-ND 4.0"]) {
    assert.equal(verifiedImageLicense(label, "https://creativecommons.org/licenses/by/4.0/", "Author", "https://commons.wikimedia.org"), null);
  }
  assert.equal(verifiedImageLicense("CC BY 4.0", "https://fake.example/licenses/by/4.0/", "Author", "https://commons.wikimedia.org"), null);
  assert.equal(verifiedImageLicense("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", "", "https://commons.wikimedia.org"), null);
});
test("Commons validation keeps source, creator, attribution and licence and rejects missing/unsafe metadata", () => {
  const page = { pageid: 1, title: "File:Cake.jpg", imageinfo: [{ mime: "image/jpeg", thumburl: "https://upload.wikimedia.org/cake.jpg", extmetadata: {
    Artist: { value: "<b>A real creator</b>" }, LicenseShortName: { value: "CC BY 4.0" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0/" }
  }}] };
  const image = parseCommonsImage(page);
  assert.equal(image?.creator, "A real creator");
  assert.match(image!.sourceUrl, /commons.wikimedia.org\/wiki/);
  assert.match(image!.attribution, /CC BY 4.0/);
  assert.equal(parseCommonsImage({ ...page, imageinfo: [{ ...page.imageinfo[0], extmetadata: {} }] }), null);
  assert.equal(parseCommonsImage({ ...page, imageinfo: [{ ...page.imageinfo[0], thumburl: "https://example.org/image.jpg" }] }), null);
});
