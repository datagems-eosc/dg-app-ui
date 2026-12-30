# User guide

The DataGEMS user interface (UI) is where you find datasets, ask questions about data and keep datasets together in collections. This guide describes each area as you meet it. For the platform as a whole, see the [DataGEMS documentation](https://datagems-eosc.github.io/).

The menu on the left lists **Home**, **Datasets**, **Chat**, **Favourites** and **My collections**. Below them, **USE-CASES** lists the use-case spaces and **RECENT CHATS** lists your conversations. Your name and email address in the top-right corner open the account menu.

## Signing in

The start page reads "Sign in to DataGEMS". Select **Sign in** and sign in with your DataGEMS account on the DataGEMS sign-in page. The UI then opens **Home**.

To sign out, open the account menu in the top-right corner and select **Logout**. Signing out also clears the dataset selections, the Language analysis and the dataset onboarding progress that the UI kept in that browser tab.

## Home

**Home** greets you by name and offers one box: "Type a topic or a question…". Type a request and press Enter, or pick one of the example questions under the box.

DataGEMS works out what you need and takes you there:

- A request for data opens **Datasets** with your words in the search box and **Smart search** on.
- A question opens a new chat that answers it.
- When the request could mean either, the UI asks "What would you like to do?" and offers **Find datasets** and **Get an answer**.
- A request DataGEMS cannot help with gets example requests to try instead.

**or browse all datasets** opens the full list. The **Explore by topic** cards open the use-case spaces.

## Datasets

**Datasets** lists the datasets you can browse. The search box matches your keywords in dataset titles and descriptions.

Switch on **Smart search** to describe what you need in a sentence, for example "rainfall data in Central Europe". Smart search looks inside the data too, so results can take a few seconds, and sorts them by relevance.

Without Smart search, **Filter** narrows the list by field of science and licence, and **Sorting** orders it by name or publication date. **Load more datasets** adds the next page.

Each dataset card has a star, **Select** and **Add**. **Select** adds the dataset to your selection, and the count button, such as **2 Selected**, lists it. **Chat with your data** there starts a chat with the selected datasets. A dataset you cannot search cannot be selected for chat. **Add** collects datasets for a collection (see [Favourites and collections](#favourites-and-collections)).

## Dataset page

Select a dataset to open its page. The top shows its name, its headline and a line of facts: when it was added, its size, its formats and its number of files and tables.

**Overview** holds the description, classification, languages, countries, source, licence and citation, with **Copy** for the citation.

**Inside this dataset** lists the files, and the sheets or tables inside them. Choose one to see its card. Depending on the file, the card has the tabs **Summary**, **Preview**, **Statistics** and **Data quality**. **Download** saves the original file. Previewing and downloading need download permission on the dataset.

**Recommended datasets** shows similar datasets you have access to.

The side column shows **Your permissions** on the dataset and its **Collections**. **Add** puts the dataset in one of your collections. With the Manage permission, **Manage** opens the group access of the dataset (see [Settings](#settings)).

## Adding a dataset

**Onboard Dataset** in the top bar opens the "Add new dataset" form. It has four parts:

1. **Dataset upload**: drop files on the upload area or select **Browse local files**. Each file shows its upload progress.
2. **Basic information**: **Title**, **Headline**, **Description** and **Keywords**.
3. **Classification**: the fields of science, **License**, **Languages** and **Country**.
4. **Additional Information**: the **Reference String (Citation)** and the **Dataset Source Link**.

Select **Start processing** to submit the dataset. The UI then opens the "Dataset processing" page for it.

The processing page lists the stages of onboarding, such as "Load dataset", "Profile data" and "Package dataset", each with its status. It updates by itself, and **Refresh status** checks at once. You can leave the page and come back later. When the dataset can be opened, **View dataset** takes you to its page.

## Chat

**Chat** in the menu opens a new chat for your question.

When no datasets are selected, DataGEMS finds datasets that can answer the question and proposes them, each with its headline. Clear the ones you do not want and select **Answer from selected datasets**.

When datasets are selected, DataGEMS answers from them. The number in the question box opens the **Selected Datasets** panel, where you remove a dataset or select **Add datasets** to choose more. **Collections** in the question box selects the datasets of a collection.

A status line shows what DataGEMS is doing and the time elapsed. An answer can hold formatted text, tables and charts. Tables open in the [answer data panel](expert-mode.md) with **Table**, **Chart** and **SQL** views. **Sources** under an answer lists the datasets it used. Under "You could also ask", select a suggested question to send it.

**RECENT CHATS** in the menu lists your conversations, with a search box and **Rename** and **Delete** for each chat.

## Favourites and collections

Select the star on a dataset card to mark it as a favourite. **Favourites** in the menu lists your favourite datasets, and you can select them and chat with them.

**My collections** lists your collections with the number of datasets in each. The search box matches collection names and dataset names. **New collection** creates an empty one. **Open** shows a collection, and **Chat with it** starts a chat with all its datasets.

To fill a collection from **Datasets**, select **Add** on the dataset cards. The **to add** button opens the list, and **Add to collection** offers **Create New** or **Add to existing**.

An open collection shows its datasets. Depending on your permissions on the collection, you can rename it, select **Add datasets**, remove datasets with **Remove from collection**, or select **Delete collection**. **Chat with this collection** starts a chat with its datasets.

## Use-case spaces

Each space under **USE-CASES** in the menu gathers the datasets of one research area.

- **Weather** has the tabs **Home**, **Chat** and **Datasets**. **Start Research** on its home tab opens a chat that answers from weather datasets. **Datasets** lists them.
- **Math** has the same tabs. **Go to MathE** opens a chat that answers from the math datasets.
- **Lifelong Learning** lists the datasets of its collection. You can select them and chat with them, as on **Datasets**.
- **Language** offers a guided analysis of language data. On its **Question** tab you ask a question and choose the analysis components: **Term frequency**, **Sentiment profile** and **Collocations**. The **Analysis** tab then shows the results with the retrieved texts, and its download button saves them as JSON or CSV. **Datasets** lists the language datasets.

## Settings

Select **Settings** in the account menu.

**Personal settings** shows your name and email address. **Open account settings** opens your DataGEMS account in a new tab. Under **Profile** you enter your **Affiliation** and **Location**, then select **Save**.

Under **ORCID**, enter your ORCID iD or a link to it, select **Continue**, check the record and select **Save**. **Unlink** removes it. **Your interests** lists the topics DataGEMS inferred from your activity and your ORCID record.

**Roles & Permissions** lists the datasets and collections that you or your groups hold permissions on. **Show permissions for** chooses yourself or one of your groups, and **Type**, **Permissions** and **Group** filter the list. A dataset name opens its page. The settings button on a dataset row opens its group access: the groups and their permissions. Where you may change access, you grant or remove a permission for a group after a confirmation.

## Getting help

When something fails, the UI shows a short message in place of the content. Many messages have an info button, **Show error details**. It opens the "Error details" dialog, which shows the message with its reference. Select **Copy error details** and include the copied text when you report the problem.

The version of the UI, for example `v1.2.0`, is shown in the bottom-right corner of every page, including the start page.

The [FAQ](faq.md) answers common questions and says where to send a report.
