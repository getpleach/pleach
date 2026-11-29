package dev.pleach.sample;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import dev.pleach.sample.app.Greeter;
import org.junit.jupiter.api.Test;

class GreeterTest {
  @Test
  void greetsByName() {
    assertEquals("Hello, Ada!", Greeter.greet("  Ada "));
  }

  @Test
  void rejectsBlankNames() {
    assertThrows(IllegalArgumentException.class, () -> Greeter.greet(" "));
  }
}
