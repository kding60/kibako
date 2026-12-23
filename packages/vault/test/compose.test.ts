import { expect, it } from "vitest";
import { noteText, parseNote, publicLinks, withoutComments } from "../src/index.ts";
import { typeOf } from "./helpers.ts";

it("writes a record out so that it reads back the same", () => {
  const recipe = typeOf("recipe");
  const data = {
    cuisine: "thai",
    tags: ["weeknight", "one-pot"],
    servings: 2,
    ingredients: [
      { item: "rice noodles", quantity: 200, unit: "g", note: "soaked" },
      { item: "eggs", quantity: 2 },
      { item: "salt" },
    ],
    method: ["Soak.", "Fry."],
    my_tweaks: "Less sugar.\n\n### Later\nMore lime.",
  };
  const note = parseNote(recipe, noteText(recipe, data, { title: "Pad thai: mine" }), { fileName: "x" });
  expect(note.problems).toEqual([]);
  expect(note.data).toEqual({ ...data, title: "Pad thai: mine" });

  const person = typeOf("person");
  const al = {
    birthday: "--04-12",
    phone: "+44 20 7946 0000",
    things_i_said_i_d_do: [{ what: "Send the plan", done: false, due: "2026-12-28" }],
    conversations: [{ date: "2026-12-01", what: "Lunch", how: "in_person" }],
  };
  const back = parseNote(person, noteText(person, al), { fileName: "Al" });
  expect(back.problems).toEqual([]);
  expect(back.data).toEqual({ ...al, title: "Al" });
});

it("drops comments, but not code that looks like one", () => {
  expect(withoutComments("a %%b%% c\n%%\nsecret\n%%\nd <!-- e\nf --> g")).toBe("a  c\nd\n g");
  expect(withoutComments("```\n%% kept\n```\nx\n%% to the end\nsecret")).toBe("```\n%% kept\n```\nx");
});

it("links only to published notes and never names the others' paths", () => {
  const hrefOf = (t: string) => (t === "Pie" ? "/recipes/pie/" : null);
  expect(publicLinks("[[Pie]], [[Pie#Method|the pie]], [[people/Al Smith|Al]] ![[x.png]]", hrefOf)).toBe(
    "[Pie](/recipes/pie/), [the pie](/recipes/pie/), Al ",
  );
});
