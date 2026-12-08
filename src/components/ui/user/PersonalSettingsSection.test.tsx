import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PersonalSettingsSection from "./PersonalSettingsSection";

describe("PersonalSettingsSection", () => {
  beforeEach(() => {
    window.__env = {
      AAI_ACCOUNT_URL: "https://identity.example.test/realms/test/account/",
    };
  });
  it("renders account management action", () => {
    render(
      <PersonalSettingsSection
        formData={{ name: "Jane", surname: "Doe" }}
        userData={{ name: "Jane", surname: "Doe", email: "jane@doe.com" }}
      />,
    );

    expect(screen.getByText("Account management")).toBeInTheDocument();
    expect(screen.getByText("Open account settings")).toBeInTheDocument();
    expect(screen.queryByText("Delete Account")).toBeNull();
  });

  it("opens AAI account management", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    render(
      <PersonalSettingsSection
        formData={{ name: "Jane", surname: "Doe" }}
        userData={{ name: "Jane", surname: "Doe", email: "jane@doe.com" }}
      />,
    );

    fireEvent.click(screen.getByText("Open account settings"));

    expect(openSpy).toHaveBeenCalledWith(
      "https://identity.example.test/realms/test/account/",
      "_blank",
      "noopener,noreferrer",
    );
    openSpy.mockRestore();
  });

  it("disables the account action when its URL is not configured", () => {
    delete window.__env?.AAI_ACCOUNT_URL;
    render(
      <PersonalSettingsSection
        formData={{ name: "Jane", surname: "Doe" }}
        userData={{ name: "Jane", surname: "Doe", email: "jane@doe.com" }}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Open account settings" }),
    ).toBeDisabled();
  });
});
