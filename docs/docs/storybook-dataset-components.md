# Dataset components

Components of the Datasets list, the dataset page and the progress page for adding a dataset. Each entry names its Storybook title and source file. [Storybook](storybook.md) explains how to open the stories.

## DatasetCard

One dataset in the Datasets list. The card shows the dataset name, its collections and licence as chips, a favourite star, the description, the file type and the size. In list view it also shows the publication date. With Smart search results, a chip shows the match score.

**Select** and **Deselect** choose the dataset for Chat. With `selectDisabledReason`, **Select** is disabled and the reason appears in a tooltip, for example "You can't search this dataset, so it can't be used in chat". **Add** calls `onAddToCollection`, and reads **Added** when `isAddedToCollection` is set. `viewMode` is `grid` (the default) or `list`.

Storybook title `Datasets/DatasetCard`, source [`src/components/DatasetCard/DatasetCard.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetCard/DatasetCard.tsx).

## DatasetOverview

The overview section of the dataset page. It shows the description, folded with [FoldedText](storybook-display-components.md#foldedtext), then up to four groups:

| Group | Fields |
| --- | --- |
| **Classification** | **Fields of science**, **Keywords** |
| **Characteristics** | **Language** or **Languages**, **Country** or **Countries** |
| **Source & licensing** | **Source** and **License**, or one **Source and license** field when both hold the same value |
| **Citation** | The citation text and a **Copy** button |

A group without values is left out. The `aside` prop holds the content shown beside the overview.

Storybook title `DatasetDetailsPage/DatasetOverview`, source [`src/components/DatasetDetailsPage/DatasetOverview/DatasetOverview.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetDetailsPage/DatasetOverview/DatasetOverview.tsx).

## DatasetPermissionsSection

The **Your permissions** section of the dataset page sidebar. It lists the user's permissions on the dataset as chips: **Browse**, **Edit**, **Download** and **Manage** first, in that order, then any other permission the Gateway returns. An answer with no permissions shows "No permissions shown". When the permissions cannot be read, it shows "Permissions unavailable". A user with the manage permission sees a **Manage** button, which opens the access dialog described next.

Storybook title `DatasetDetails/DatasetPermissionsSection`, source [`src/components/DatasetDetailsPage/DatasetSidebar/DatasetPermissionsSection.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetDetailsPage/DatasetSidebar/DatasetPermissionsSection.tsx).

## DatasetAccessView

The dialog for group access to a dataset. Under **Group permissions** it lists the groups that hold a permission on the dataset and the groups the user can choose, with a **Search groups** field. Each permission is a switch, and "Changes apply immediately." Removing a permission, granting **Manage** or **Delete**, and granting to the group that stands for everyone each ask for confirmation first. The result of each change appears with its group. **Refresh access** reads the group permissions again. **Done** closes the dialog. A user who may grant access but cannot read who holds it gets a form for granting only.

Storybook title `DatasetPermissions/DatasetAccessView`, source [`src/components/DatasetPermissions/DatasetAccessView.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetPermissions/DatasetAccessView.tsx).

## ProcessingView

The progress page shown after a dataset is submitted, headed **Dataset processing** with the dataset title below. A notice states the overall progress, the [StageList](#stagelist) shows each stage, and a status line reads "Updates automatically" or "Updating…" while the page follows the process. When processing is complete and the user can open the dataset, **View dataset** is the main action. When access to the new dataset is not confirmed, **Check again** checks it. **Refresh status** in the stages header reads the progress again.

Storybook title `Dataset Onboarding/Processing View`, source [`src/components/DatasetOnboarding/ProcessingView.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetOnboarding/ProcessingView.tsx).

## StageList

The rows of processing stages on the progress page. Each row has a stage name, such as **Load dataset**, **Profile data** or **Package dataset**, and one of these states: **Waiting to start**, **In progress**, **Completed**, **Failed**, **Not run**, **No update available** or **Status unavailable**. A stage of an unrecognised kind is named **Additional processing step**. The default variant is a numbered list. `variant="unmatched"` is an unnumbered list, for steps whose order is not known.

Storybook title `Dataset Onboarding/Stage List`, source [`src/components/DatasetOnboarding/StageList.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/DatasetOnboarding/StageList.tsx).
