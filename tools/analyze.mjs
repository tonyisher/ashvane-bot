import sharp from "sharp";
const src = process.argv[2];
const { data, info } = await sharp(src).raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;
const dark = (x, y) => {
    const i = (y * W + x) * C;
    return Math.max(data[i], data[i + 1], data[i + 2]) < 70;
};
let rows = [],
    cols = [];
for (let y = 0; y < H; y += 8) {
    let n = 0;
    for (let x = 0; x < W; x++) if (dark(x, y)) n++;
    rows.push(`${y}:${n}`);
}
for (let x = 0; x < W; x += 8) {
    let n = 0;
    for (let y = 0; y < H; y++) if (dark(x, y)) n++;
    cols.push(`${x}:${n}`);
}
console.log(W, H, C);
console.log("ROWS", rows.join(" "));
console.log("COLS", cols.join(" "));
