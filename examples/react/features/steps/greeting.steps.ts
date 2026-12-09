import { Then, When } from "@cucumber/cucumber";
import { greetingText, makeGreeting } from "../../src/domain/greeting.ts";

// Step definitions for greeting.feature; Cucumber gives each scenario a fresh World (this).
type World = { greeting?: string; refusal?: unknown };

When("I greet {string}", function (this: World, name: string) {
  try {
    this.greeting = greetingText(makeGreeting(name));
  } catch (e) {
    this.refusal = e;
  }
});

Then("the greeting is {string}", function (this: World, expected: string) {
  if (this.greeting !== expected)
    throw new Error(`expected "${expected}", got "${this.greeting}"`);
});

Then("the greeting is refused", function (this: World) {
  if (!(this.refusal instanceof Error))
    throw new Error("expected the greeting to be refused");
});
