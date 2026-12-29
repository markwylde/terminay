process.stdin.setRawMode(true);
process.stdin.resume();
let reply = "";
process.stdin.on("data", (bytes) => { reply += bytes.toString("hex"); });
process.stdout.write("\x1b[2;3H\x1b[6n");
setTimeout(() => {
  process.stdout.write(`\nREPLY:${reply}\n`, () => process.exit());
}, 1_000);
