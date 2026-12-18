import { test } from "node:test";
import assert from "node:assert/strict";
import { linkPlaces, mapsUrl } from "../public/maplinks.js";

test("[[施設名]] を Google マップの検索リンクにする", () => {
  assert.equal(
    linkPlaces("宿は[[ホテルマイステイズ浅草橋]]です"),
    "宿は[ホテルマイステイズ浅草橋](https://www.google.com/maps/search/?api=1&query=%E3%83%9B%E3%83%86%E3%83%AB%E3%83%9E%E3%82%A4%E3%82%B9%E3%83%86%E3%82%A4%E3%82%BA%E6%B5%85%E8%8D%89%E6%A9%8B)です",
  );
});

test("空白・カッコ・&・Markdown 記号を含む名前でもリンクが壊れない", () => {
  assert.equal(mapsUrl("一蘭 渋谷店"), "https://www.google.com/maps/search/?api=1&query=%E4%B8%80%E8%98%AD%20%E6%B8%8B%E8%B0%B7%E5%BA%97");
  const out = linkPlaces("[[A&B (本店)]] と [[*Cafe_1*]]");
  assert.ok(out.includes("query=A%26B%20%28%E6%9C%AC%E5%BA%97%29)"));
  assert.ok(out.startsWith("[A&B (本店)]("));
  assert.ok(out.includes("[\\*Cafe\\_1\\*](https://www.google.com/maps/search/?api=1&query=*Cafe_1*)"));
});

test("表の中でも使え、| や改行を含むもの・空のものは変えない", () => {
  assert.equal(linkPlaces("| 13:00 | [[浅草寺]] |"), `| 13:00 | [浅草寺](${mapsUrl("浅草寺")}) |`);
  assert.equal(linkPlaces("[[a|b]] [[\n]] [[]]"), "[[a|b]] [[\n]] [[]]");
});

test("届いている途中の閉じていない [[ は、かっこを隠す", () => {
  assert.equal(linkPlaces("宿は[[ホテルマイ", { streaming: true }), "宿はホテルマイ");
  assert.equal(linkPlaces("宿は[[ホテルマイ"), "宿は[[ホテルマイ");
  assert.equal(linkPlaces("[[浅草寺]]と[[上野", { streaming: true }), `[浅草寺](${mapsUrl("浅草寺")})と上野`);
});
