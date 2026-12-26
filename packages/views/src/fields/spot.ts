/** Room for a finger around what is too small for one. */
const REACH =
  "pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-2 pointer-coarse:after:content-['']";
/** Something to press, with a shade that says it can be. */
export const SPOT = `${REACH} can-set relative inline-block max-w-full cursor-pointer rounded-sm transition-colors duration-150 hover:bg-foreground/7 has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-ring`;
/** Words have no edge of their own, so the shade is a little wider than they are. */
export const ROOM = "-mx-1 max-w-[calc(100%+0.5rem)] px-1 align-top";
