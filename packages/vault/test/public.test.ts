import { expect, it } from "vitest";
import { publicLinks, withoutComments } from "../src/index.ts";

it("drops comments, but not code that looks like one", () => {
  expect(withoutComments("a %%b%% c\n%%\nsecret\n%%\nd <!-- e\nf --> g")).toBe("a  c\nd\n g");
  expect(withoutComments("```\n%% kept\n```\nx\n%% to the end\nsecret")).toBe("```\n%% kept\n```\nx");
});

it("a comment after code is still a comment, however the code was fenced", () => {
  const gone = (text: string) => expect(withoutComments(`${text}\nend %%SECRET%%`)).not.toContain("SECRET");
  gone("```npm i```");
  gone("2. ```sh\n   ls\n   ```");
  gone("- ```sh\n  ls");
  gone("> ```\n> ls");
  gone("```\nls\n``` not the end\n```");
  gone("    ```\n");
  gone("1. a\n    ```\n    ls\n    ```");
  expect(withoutComments("- ```sh\n  %% kept\n  ```\n- x")).toContain("%% kept");
});

it("takes the address out of every kind of link, and pictures and tags with it", () => {
  const hrefOf = (t: string) => (t === "cooking/Apple pie.md" ? "/pie/" : null);
  const shown = (text: string) => publicLinks(text, hrefOf);
  expect(shown("[a friend](people/Ana%20Smith.md) and ![pic](attachments/secret.jpg)")).toBe(
    "a friend and pic",
  );
  expect(shown('[x](<people/Ana Smith.md> "Ana") [y](obsidian://open?file=Ana)')).toBe("x y");
  expect(shown("[pie](../cooking/Apple%20pie.md#Method)")).toBe("[pie](/pie/)");
  expect(shown("[web](https://a.example/b_(c)) <https://a.example>")).toBe(
    "[web](https://a.example/b_(c)) <https://a.example>",
  );
  expect(shown("See [Ana][r].\n\n[r]: people/Ana.md")).toBe("See Ana.\n");
  expect(shown('a <img src="people/Ana.jpg"> b')).toBe("a  b");
  expect(shown("```sh\nif [[ -f x ]]\n```")).toBe("```sh\nif [[ -f x ]]\n```");
});

it("links only to published notes and never names the others' paths", () => {
  const hrefOf = (t: string) => (t === "Pie" ? "/recipes/pie/" : null);
  expect(publicLinks("[[Pie]], [[Pie#Method|the pie]], [[people/Al Smith|Al]] ![[x.png]]", hrefOf)).toBe(
    "[Pie](/recipes/pie/), [the pie](/recipes/pie/), Al ",
  );
});
