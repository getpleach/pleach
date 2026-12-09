Feature: Greeting
  A greeting names a person. A blank name greets no one.

  Scenario: Greets by name, without surrounding spaces
    When I greet "  Ada "
    Then the greeting is "Hello, Ada!"

  Scenario: Refuses a blank name
    When I greet " "
    Then the greeting is refused
