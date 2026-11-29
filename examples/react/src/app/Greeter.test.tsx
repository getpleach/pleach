import { render, screen } from "@testing-library/react";
import { Greeter } from "./Greeter";

test("greets by name", () => {
  render(<Greeter name="  Ada " />);
  expect(screen.getByText("Hello, Ada!")).toBeDefined();
});

test("rejects blank names", () => {
  expect(() => render(<Greeter name=" " />)).toThrow("name must not be blank");
});
