import { Notice } from "obsidian";

const show = (message: string) => {
  new Notice(message);
};

export const toast = { success: show, error: show };
