import { greetingText, makeGreeting } from "../domain/greeting";

/** Application layer: depends on the domain, never the other way round. */
export function Greeter({ name }: { name: string }) {
  return <p>{greetingText(makeGreeting(name))}</p>;
}
