import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const repositoryRoot = resolve(import.meta.dirname, "..");

function trackedFiles() {
  return execFileSync("git", ["ls-files", "-z"], {
    cwd: repositoryRoot,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
}

function textAttributes(files) {
  const output = execFileSync("git", ["check-attr", "-z", "--stdin", "text"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    input: `${files.join("\0")}\0`,
  })
    .split("\0")
    .filter(Boolean);

  assert.equal(output.length, files.length * 3, "Git returned malformed text attributes");
  return new Map(files.map((file, index) => [file, output[index * 3 + 2]]));
}

test("tracked text files use LF endings", () => {
  const attributes = readFileSync(resolve(repositoryRoot, ".gitattributes"), "utf8");
  assert.match(attributes, /^\* text=auto eol=lf$/m);

  const files = trackedFiles();
  const textByFile = textAttributes(files);
  const filesWithCarriageReturns = files.filter((file) => {
    if (textByFile.get(file) === "unset") return false;
    return readFileSync(resolve(repositoryRoot, file)).includes(0x0d);
  });

  assert.deepEqual(
    filesWithCarriageReturns,
    [],
    "Tracked text files must use LF endings. Run git add --renormalize . after fixing .gitattributes.",
  );
});
