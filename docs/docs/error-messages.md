# Error messages

When a request to the DataGEMS Gateway fails, the UI shows one short message the user can act on, followed by a support reference. It never shows the raw response, a stack trace, an internal service name or other technical detail. The details stay in the browser logs for support.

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

`causes` lists the errors forwarded from other services, from the nearest service to the one where the failure started (the last entry). The UI picks the first match of:

1. the **last** entry in `causes` with `visibility: "user"` and a message;
2. otherwise the top-level `message`, when the top level has `visibility: "user"`;
3. otherwise fixed copy: "The service is temporarily unavailable. Please try again." for a server or upstream failure (HTTP 5xx, or a 424 whose original cause is a `system` error, a 5xx or no answer at all), and "Something went wrong. Please try again." for anything else.

A missing or unknown `visibility` counts as `system`. Messages marked `system`, the `context` object (for example field-level validation errors) and the `source`, `code` and `statusCode` of a cause are never shown. Messages are rendered as plain text.

In the example above the user sees "The question cannot be answered from this dataset. Reference: 4f0c2a9e".

Some screens keep their own copy for specific cases: Smart search on the Datasets page, the dataset page's "not found" and "no access" states, permission management and Home intent routing.

## Support reference

When the body has a top-level `correlationId`, the message ends with `Reference:` and its first 8 characters. Users can quote it when reporting a problem; the full ID is in the browser log next to the HTTP status, the Gateway code and the original cause's service and status. The `correlationId` of a cause is not used.

## Responses without a readable body

Some errors arrive with an empty or non-JSON body, for example a 401 or 404 the Gateway answers before its own code runs. These show the fixed copy for their HTTP status and never fail while being read.

## Earlier Gateway format

Gateway versions before v2.0.0 return `message` as an object (`source`, `statusCode`, `correlationId`, `payload`) instead of a string. Until every environment runs v2.0.0 or later, the UI still reads that format with its earlier rules: an unanswerable question from in-dataset discovery (upstream 400 or 422) shows the service's message from the payload or "This question can't be answered from the selected data. Try rephrasing it." (always the latter on the Language question page), an upstream 5xx or unreachable service shows the unavailable copy, and anything else the generic copy.

## No access versus an expired session

On a 401 the UI normally refreshes the session, retries once, and sends the user to sign in if that fails. Some Gateway endpoints answer "no access" with 401 and `code` 101 instead of 403. Such a response is handed back to the screen as it is: no refresh, no retry and no sign-out. Any other 401, including one with an empty body, keeps the refresh and sign-in behaviour.

## Dataset onboarding

When onboarding is rejected with a validation error that names the `DataLocations` field (`context.errors[].field`, or the message key in the earlier format), the UI retries once with the alternative storage path. Other validation errors are not retried and show their message.

## Where the code lives

- `src/lib/gatewayError.ts`: reads both formats, chooses the message and the kind, adds the reference and logs the details.
- `src/hooks/useApi.ts`: every Gateway call turns a failed response into that error; onboarding's location retry.
- `src/lib/utils.ts` (`fetchWithAuth`): the 401 handling, including the no-access case.
- `src/lib/apiErrors.ts`: the fixed copy.
