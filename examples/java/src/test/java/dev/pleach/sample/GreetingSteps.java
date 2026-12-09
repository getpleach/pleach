package dev.pleach.sample;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;

import dev.pleach.sample.app.Greeter;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

/** Step definitions for greeting.feature. */
public class GreetingSteps {
  private String greeting;
  private RuntimeException refusal;

  @When("I greet {string}")
  public void greet(String name) {
    try {
      greeting = Greeter.greet(name);
    } catch (IllegalArgumentException e) {
      refusal = e;
    }
  }

  @Then("the greeting is {string}")
  public void greetingIs(String expected) {
    assertEquals(expected, greeting);
  }

  @Then("the greeting is refused")
  public void refused() {
    assertInstanceOf(IllegalArgumentException.class, refusal);
  }
}
