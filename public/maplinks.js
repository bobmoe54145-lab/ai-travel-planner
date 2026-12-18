// AI が [[施設名]] と囲んだ名前を、Google マップの検索リンク（Markdown）に変える。
// URL は AI に書かせず、ここで作るので、リンク切れにならない。

const PLACE = /\[\[([^\[\]\n|]{1,80})\]\]/g;
const MAPS = "https://www.google.com/maps/search/?api=1&query=";

export function mapsUrl(name) {
  // Markdown のリンクを壊さないよう、カッコも %28 %29 にする
  return MAPS + encodeURIComponent(name).replace(/\(/g, "%28").replace(/\)/g, "%29");
}

export function linkPlaces(text, { streaming = false } = {}) {
  let out = text.replace(PLACE, (_, raw) => {
    const name = raw.trim();
    if (!name) return raw;
    // 表示する名前の中の Markdown 記号は、そのまま文字として出す
    const label = name.replace(/([\\`*_[\]])/g, "\\$1");
    return `[${label}](${mapsUrl(name)})`;
  });
  // 届いている途中で閉じていない [[ は、かっこを隠して名前だけ出す
  if (streaming) out = out.replace(/\[\[([^\[\]\n]*)$/, "$1");
  return out;
}
