# FAQ

## How do I sign in?

Open the UI and select **Sign in**. The DataGEMS sign-in page opens, and after you sign in with your DataGEMS account the UI shows **Home**. See [Signing in](user-guide.md#signing-in).

## How do I sign out?

Open the account menu in the top-right corner and select **Logout**. See [Signing in](user-guide.md#signing-in).

## How do I change my password or account details?

Open the account menu, select **Settings**, and on **Personal settings** select **Open account settings**. Your DataGEMS account page opens in a new tab. See [Settings](user-guide.md#settings).

## Why do I see some datasets and not others?

The platform grants access per dataset. The **Datasets** list shows the datasets your account has access to. See [Datasets](user-guide.md#datasets).

## Why does a menu entry appear in one deployment and not in another?

Each deployment switches some parts of the UI on or off with feature flags. [Configuration](configuration.md#feature-flags) lists them.

## Where is the application version shown?

In the bottom-right corner of every page, for example `v1.2.0`.

## What do I send when I report a problem?

Describe what you did and what you saw, and add the version of the UI. When the error message has an info button, select it, then select **Copy error details** in the dialog. The copied text includes the "Reference" of the failed request when there is one. Send the report to the [DataGEMS Help Desk](https://datagems.eu/contact-us/). See [Getting help](user-guide.md#getting-help).

## Which API does the UI use?

The UI reads and changes data through the Gateway and signs users in through the DataGEMS AAI (Keycloak). See [Gateway and AAI](interfaces.md).

## How do I run the UI locally?

Install Node.js 20 and pnpm, then follow [Developer onboarding](onboarding.md).
