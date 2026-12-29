import { within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import LoginScreen from "@/components/LoginScreen";
import RootLayout from "./layout";

vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "" }),
  Geist_Mono: () => ({ variable: "" }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  { version: "2.3.4", expected: ["v2.3.4"] },
  { version: undefined, expected: [] },
  { version: "", expected: [] },
])(
  "shows a single sign-in version when available ($version)",
  ({ version, expected }) => {
    vi.stubEnv("NEXT_PUBLIC_APP_VERSION", version);
    const html = renderToStaticMarkup(
      <RootLayout>
        <LoginScreen />
      </RootLayout>,
    );
    const page = new DOMParser().parseFromString(html, "text/html");
    const labels = within(page.body).queryAllByText(/^v$|^v?\d+\.\d+\.\d+/);

    expect(labels.map((label) => label.textContent)).toEqual(expected);
  },
);
