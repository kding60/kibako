// The web app's read-only demo does not exist here: every write goes through.
const controls = { readOnly: false, prompt: () => undefined, refused: () => false };

export function useDemo() {
  return controls;
}
