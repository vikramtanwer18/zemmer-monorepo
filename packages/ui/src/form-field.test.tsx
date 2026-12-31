import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FormField } from "./form-field";

describe("FormField password eye", () => {
  it("shows and hides the password; the value and name stay the same", async () => {
    render(<FormField label="Password" name="password" type="password" />);
    const input = screen.getByLabelText("Password", { exact: true });
    await userEvent.type(input, "s3cret-pass");
    expect(input).toHaveAttribute("type", "password");

    const show = screen.getByRole("button", { name: "Show password" });
    expect(show).toHaveAttribute("type", "button"); // never submits the form
    expect(show).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(show);
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveValue("s3cret-pass");
    expect(input).toHaveAttribute("name", "password");

    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(hide);
    expect(input).toHaveAttribute("type", "password");
  });

  it("names the button after the field and adds nothing to other inputs", () => {
    render(
      <>
        <FormField label="Key secret" name="keySecret" type="password" />
        <FormField label="Email" name="email" type="email" />
      </>,
    );
    expect(
      screen.getByRole("button", { name: "Show key secret" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
