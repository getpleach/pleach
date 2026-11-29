package dev.pleach.sample.domain;

/** A greeting for a non-blank name: invalid greetings cannot be constructed. */
public record Greeting(String name) {
  public Greeting {
    if (name == null || name.isBlank()) {
      throw new IllegalArgumentException("name must not be blank");
    }
    name = name.strip();
  }

  public String text() {
    return "Hello, " + name + "!";
  }
}
