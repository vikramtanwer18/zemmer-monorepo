import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { cn } from "./cn";

describe("Button", () => {
  it("calls onClick", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("when loading: is disabled, has aria-busy, and ignores clicks", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("cn", () => {
  it("lets a later class override an earlier conflicting one", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("bg-primary", false && "hidden", "bg-danger")).toBe("bg-danger");
  });
});

/** An action that stays pending until the test lets it finish. */
function slowAction() {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  return { action: async () => done, finish };
}

describe("Button in a plain <form action>", () => {
  it("spins and is disabled while the action runs, then comes back", async () => {
    const { action, finish } = slowAction();
    render(
      <form action={action}>
        <Button type="submit">Create plans in Razorpay</Button>
      </form>,
    );
    const button = screen.getByRole("button", {
      name: "Create plans in Razorpay",
    });
    expect(button).not.toHaveAttribute("aria-busy");
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
    expect(button).toBeDisabled();
    finish();
    await waitFor(() => expect(button).not.toHaveAttribute("aria-busy"));
    expect(button).toBeEnabled();
  });

  it("with two submit buttons, only the pressed one spins (both are locked)", async () => {
    const { action, finish } = slowAction();
    render(
      <form action={action}>
        <Button type="submit" name="intent" value="save">
          Save
        </Button>
        <Button type="submit" name="intent" value="delete" variant="danger">
          Delete
        </Button>
      </form>,
    );
    const save = screen.getByRole("button", { name: "Save" });
    const del = screen.getByRole("button", { name: "Delete" });
    await userEvent.click(del);
    await waitFor(() => expect(del).toHaveAttribute("aria-busy", "true"));
    expect(save).not.toHaveAttribute("aria-busy");
    expect(save).toBeDisabled();
    finish();
    await waitFor(() => expect(save).toBeEnabled());
  });

  it("a plain button never spins on its own and has the hand cursor", () => {
    render(
      <form action={async () => {}}>
        <Button>Cancel</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Cancel" });
    expect(button).toHaveAttribute("type", "button");
    expect(button.className).toContain("cursor-pointer");
    expect(button).not.toHaveAttribute("aria-busy");
  });
});
