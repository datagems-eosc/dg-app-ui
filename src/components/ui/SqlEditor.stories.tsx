import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { SqlEditor, type SqlEditorProps } from "./SqlEditor";

function ControlledSqlEditor(props: SqlEditorProps) {
  const [value, setValue] = useState(props.value);
  return <SqlEditor {...props} value={value} onChange={setValue} />;
}

const meta: Meta<typeof SqlEditor> = {
  title: "UI/SqlEditor",
  component: SqlEditor,
  render: (args) => <ControlledSqlEditor {...args} />,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  args: { label: "SQL", onChange: () => {} },
};

export default meta;
type Story = StoryObj<typeof SqlEditor>;

/** Chat answer in Expert mode: the SQL generated for the answer. */
export const GeneratedQuery: Story = {
  args: {
    value: `SELECT d.day, d.t2m - 273.15 AS celsius
FROM tmean d
WHERE d.day BETWEEN '1991-01-01' AND '1991-01-31' -- January
  AND d.t2m IS NOT NULL
ORDER BY d.day
LIMIT 50`,
  },
};

export const Empty: Story = {
  args: { value: "", placeholder: "SELECT … FROM …" },
};

export const ReadOnly: Story = {
  args: { value: "SELECT * FROM tmean LIMIT 10", readOnly: true },
};

/** Long lines wrap instead of scrolling sideways on narrow screens. */
export const LongLine: Story = {
  args: {
    value:
      "SELECT station_id, name, latitude, longitude, elevation, operator, opened_on, closed_on FROM stations WHERE operator = 'ARPAV - Agenzia Regionale per la Prevenzione e Protezione Ambientale del Veneto'",
  },
  parameters: { viewport: { defaultViewport: "mobile1" } },
};

export const TableSuggestions: Story = {
  args: {
    value: "SELECT * FROM ",
    tableOptions: [
      {
        label: "stations.csv",
        datasetName: "ARPAV weather stations",
        identifier: '"stations"',
        tableKey: "arpav/stations",
      },
      {
        label: "stations.csv",
        datasetName: "Adige river gauges",
        identifier: '"stations"',
        tableKey: "adige/stations",
      },
    ],
  },
};
