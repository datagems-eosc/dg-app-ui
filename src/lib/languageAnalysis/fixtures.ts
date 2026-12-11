export const DATASET_ID = "5f0c1d2e-0000-4000-8000-000000000001";
export const PASSAGE_OBJECT_ID = "5f0c1d2e-0000-4000-8000-0000000000a1";
export const CONVERSATION_ID = "5f0c1d2e-0000-4000-8000-0000000000c1";
export const ENTRY_ID = "article_Danube";

const DANUBE_METADATA = {
  id: ENTRY_ID,
  title: "Danube",
  year: "1911",
  language: "en",
  file_name: "danube.xml",
  file_object_id: "5f0c1d2e-0000-4000-8000-0000000000f1",
  original_filename: "danube-original.xml",
};

export const analysisPayload = {
  query_time: 0.9,
  results: [
    {
      content: "Vienna lies on the Danube.",
      dataset_id: DATASET_ID,
      object_id: PASSAGE_OBJECT_ID,
      similarity: 0.71,
      metadata: DANUBE_METADATA,
      term_frequency: [
        { term: "vienna", frequency: 0.052632, count: 3 },
        { term: "danube", frequency: 0.035088, count: 2 },
      ],
      sentiment_profile: {
        label: "neutral",
        positive_terms: 2,
        negative_terms: 1,
        neutral_terms: 7,
        total_terms: 10,
        polarity_score: 0.2,
        subjectivity_score: 0.4,
      },
      collocations: [
        { terms: ["old", "town"], count: 2, association_score: 4.5 },
      ],
    },
    {
      content: "The old town of Vienna is a heritage site.",
      dataset_id: DATASET_ID,
      object_id: "5f0c1d2e-0000-4000-8000-0000000000a2",
      similarity: 0.88,
      metadata: {},
      term_frequency: [{ term: "vienna", frequency: 0.017544, count: 1 }],
      sentiment_profile: {
        label: "positive",
        positive_terms: 3,
        negative_terms: 0,
        neutral_terms: 7,
        total_terms: 10,
        polarity_score: 0.6,
        subjectivity_score: 0.2,
      },
      collocations: [
        { terms: ["old", "town"], count: 1, association_score: 5.1 },
        { terms: ["heritage", "site"], count: 1, association_score: 3.2 },
      ],
    },
  ],
};

export const envelopedWithData = {
  result: analysisPayload,
  conversationId: CONVERSATION_ID,
};

export const envelopedWithoutConversationId = { result: analysisPayload };

export const envelopedEmpty = {
  result: { query_time: 0.4, results: [] },
  conversationId: null,
};

export const envelopedAllFieldsOmitted = { result: {} };

export const envelopedNullFields = {
  result: { query_time: null, results: null },
  conversationId: null,
};

export const passagesWithoutFeatures = {
  result: {
    query_time: 0.3,
    results: [
      {
        content: "Vienna lies on the Danube.",
        dataset_id: DATASET_ID,
        object_id: PASSAGE_OBJECT_ID,
        similarity: 0.71,
        metadata: {},
      },
      {
        content: "The old town of Vienna is a heritage site.",
        dataset_id: DATASET_ID,
        object_id: "5f0c1d2e-0000-4000-8000-0000000000a2",
        similarity: 0.88,
        metadata: {},
        term_frequency: null,
        sentiment_profile: null,
        collocations: null,
      },
    ],
  },
  conversationId: null,
};

export const unrecognizedEnvelope = {
  items: [{ text: "Vienna lies on the Danube." }],
  count: 1,
};

export const wrongTypeResults = {
  result: { query_time: 0.4, results: "Vienna lies on the Danube." },
  conversationId: null,
};
