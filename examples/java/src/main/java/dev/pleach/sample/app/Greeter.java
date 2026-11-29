package dev.pleach.sample.app;

import dev.pleach.sample.domain.Greeting;

/** Application layer: depends on the domain, never the other way round. */
public final class Greeter {
  private Greeter() {}

  public static String greet(String name) {
    return new Greeting(name).text();
  }
}
