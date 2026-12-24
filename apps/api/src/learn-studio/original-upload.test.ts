import test from "node:test";
import assert from "node:assert/strict";
import {zipSync,strToU8} from "fflate";
import {decodeOriginalUpload,originalMime} from "./original-upload.js";

test("original upload validates canonical base64, file kind and signatures",()=>{
 const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]);
 const decoded=decodeOriginalUpload(Buffer.from(png).toString("base64"));
 assert.deepEqual(decoded,png);
 assert.equal(originalMime(png,"image","image/png"),"image/png");
 assert.equal(originalMime(png,"image","image/jpeg"),null);
 assert.equal(originalMime(png,"video","video/mp4"),null);
 assert.equal(originalMime(strToU8("<svg><script/></svg>"),"image","image/svg+xml"),null);
 assert.equal(decodeOriginalUpload("AAAA===="),null);
 assert.equal(decodeOriginalUpload("!!!!"),null);
 assert.equal(originalMime(strToU8("%PDF-1.7"),"document","application/pdf"),"application/pdf");
});
test("slide decks require an Office container and reject wrong or macro files",()=>{
 const ppt="application/vnd.openxmlformats-officedocument.presentationml.presentation";
 const base={"[Content_Types].xml":strToU8("<Types/>"),"ppt/presentation.xml":strToU8("<presentation/>")};
 assert.equal(originalMime(zipSync(base),"slide_deck",ppt),ppt);
 assert.equal(originalMime(strToU8("fake pptx"),"slide_deck",ppt),null);
 assert.equal(originalMime(zipSync({"unrelated.txt":strToU8("x")}),"slide_deck",ppt),null);
 assert.equal(originalMime(zipSync({...base,"ppt/vbaProject.bin":strToU8("x")}),"slide_deck",ppt),null);
});
