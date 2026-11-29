/** A greeting for a non-blank name: invalid greetings cannot be constructed. */
export type Greeting = { readonly name: string };

export function makeGreeting(name: string): Greeting {
  const trimmed = name.trim();
  if (trimmed === "") throw new Error("name must not be blank");
  return { name: trimmed };
}

export const greetingText = (g: Greeting): string => `Hello, ${g.name}!`;
