# Error messages

When a request to the DataGEMS Gateway fails, the UI shows one short message. It adds no advice such as "try again" or "rephrase", and it never shows the raw response, a stack trace, an internal service name or other technical detail. The details stay in the browser logs for support.

## Which message is shown

The Gateway returns errors in the common error format specified for all DataGEMS services (Gateway v2.0.0 and later):

```json
{
  "source": "dg-app-api",
  "code": 104,
  "visibility": "user",
  "message": "The request could not be completed because a platform service failed.",
  "correlationId": "4f0c2a9e-…",
  "causes": [
    { "statusCode": 400, "source": "in-dataset-discovery", "code": "QUESTION_UNANSWERABLE", "visibility": "user", "message": "The question cannot be answered from this dataset." }
  ]
}
```

`causes` lists the errors forwarded from other services, from the nearest service to the one where the failure started (the last entry). The UI shows:

1. the **last** entry in `causes` with `visibility: "user"` and a message;
2. otherwise the top-level `message` if the top level has `visibility: "user"`: an error the Gateway raised itself, such as "The request is not valid." or a not-found message, or, over `causes`, its fixed wrapper for a failed platform service ("The request could not be completed because a platform service failed." or "…returned an unexpected response.");
3. otherwise fixed copy: "The service is temporarily unavailable." for a server or upstream failure (HTTP 5xx, or a 424 whose original cause is a `system` error, a 5xx or no answer at all), and "Something went wrong." for anything else.

Every screen follows this order. A missing or unknown `visibility` counts as `system`. Messages marked `system`, the `context` object (for example field-level validation errors) and the `source`, `code` and `statusCode` of a cause are never shown. Messages are rendered as plain text.

In the example above the user sees "The question cannot be answered from this dataset."

Some screens show their own copy in place of rule 3, and still show a message from rules 1 and 2 when there is one: Smart search and "Load more" on the Datasets page, the use-case collection pages, chat history (loading, searching and loading more chats), the messages of a conversation ("We couldn't load this conversation. Reload the page to try again."), the collection picker of "Add to Collection", the group permissions of the earlier permissions window, the dataset page ("We couldn't load this dataset."), file preview and download on the dataset page, the SQL run panel in expert mode, Personal Settings and Recommended datasets. The dataset page's "not found" and "no access" states, permission management and Home intent routing always keep their own copy.

In Chat, the error of a failed question is shown directly under that question. The question stays in the conversation until the next question or confirmed proposal, and the question box is empty and ready for another one. A search that finds no datasets is not an error; Chat answers it in the conversation.

## Error details

Some messages are followed by an info button ("Show error details") that opens an "Error details" dialog. The button stays in place; the dialog closes with its close button, Escape or a click outside, and focus returns to the button. The dialog shows the details in a code block with a "Copy error details" button, which copies them as plain text (a chain is drawn with `└─`, each level indented three spaces).

- Fixed copy (rule 3) is shown when nothing in the body is marked `user`. When the body has a top-level `correlationId`, the dialog shows the copy and, under "Reference", the whole ID, so users can report it. The `correlationId` of a cause is not used. Screens with their own copy offer the reference the same way, from the failure's top-level `correlationId`, for example Recommended datasets when its request or the dataset's feature status fails ("Recommendations are not available for this dataset right now."). The dataset page's "not found" and "no access" states and the preview's "Previewing this file needs download access." name the cause and have no details.
- A message written for users (rules 1 and 2) gets the button when the body holds more than one `user` message, or when its one `user` message has a `correlationId`, so even a single message can be reported: the dialog lists every `user` message, the top level first and the original failure last, each text once. Each message is followed by its own `correlationId` as "Reference:" when it has one, and each cause is indented under the message before it with a connecting line, without numbers. `system` messages are left out.

The browser log keeps the ID next to the HTTP status, the Gateway code and the original cause's service and status.

The message, the reference and the chain travel apart (`GatewayError.message`, `GatewayError.reference` and `GatewayError.chain`); screens keep them together as `{ text, reference?, chain? }` and render them with `ui/ErrorMessage`.

## Errors inside an answer

An answer in Chat can arrive with HTTP 200 and hold errors in `result.errors`. They are read and shown by the same rules, with Chat's own copy in place of rule 3. See [Chat answers](chat-answers.md#errors-next-to-outputs).

## Responses without a readable body

Some errors arrive with an empty or non-JSON body, for example a 401 or 404 the Gateway answers before its own code runs. These show the fixed copy for their HTTP status and never fail while being read.

## Earlier Gateway format

Gateway versions before v2.0.0 return `message` as an object (`source`, `statusCode`, `correlationId`, `payload`) instead of a string. Until every environment runs v2.0.0 or later, the UI still reads that format: a failure from in-dataset discovery (upstream 400 or 422) shows the service's own message from the payload, an upstream 5xx or unreachable service shows the unavailable copy, and anything else the generic copy. The copy offers the reference as above; the service's message has no details.

## No access versus an expired session

On a 401 the UI normally refreshes the session, retries once, and sends the user to sign in if that fails. Some Gateway endpoints answer "no access" with 401 and `code` 101 instead of 403. Such a response is handed back to the screen as it is: no refresh, no retry and no sign-out. Any other 401, including one with an empty body, keeps the refresh and sign-in behaviour.

## Dataset onboarding

When onboarding is rejected with a validation error that names the `DataLocations` field (`context.errors[].field`, or the message key in the earlier format), the UI retries once with the alternative storage path. Other validation errors are not retried and show their message.

## Where the code lives

- `src/lib/gatewayError.ts`: reads both formats, chooses the message and the kind, keeps the reference of fixed copy and the chain of user messages, and logs the details; `shownError` turns any error into what a screen shows; `gatewayErrorFromAnswer` reads the errors inside an answer.
- `src/components/ui/ErrorMessage.tsx`: the message, and its info button and "Error details" dialog.
- `src/hooks/useApi.ts`: every Gateway call turns a failed response into that error; onboarding's location retry.
- `src/lib/utils.ts` (`fetchWithAuth`): the 401 handling, including the no-access case.
- `src/lib/apiErrors.ts`: the fixed copy.
