import type { ValidationResult } from "../types.ts"
import { normalize } from "./normalize.ts"

export function validateInput(input: string, blocked: string[], maxLength = 1000): ValidationResult {

  const errors: string[] = [];

  if (!input || input.trim() === "") {
    errors.push("Input cannot be empty.");
  }

  const normalizedInput = normalize(input ?? "");
  if (blocked.some(blockedWord => normalizedInput.includes(normalize(blockedWord)))) {
    errors.push("Input contains blocked words.");
  }

  if (input.length > maxLength) {
    errors.push(`Input exceeds maximum length of ${maxLength} characters.`);
  }

  return {
    isValid: errors.length === 0,
    errors
  }

}
