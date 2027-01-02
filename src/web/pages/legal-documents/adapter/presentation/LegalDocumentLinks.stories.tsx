import type { Meta, StoryObj } from "@storybook/react-vite";
import { LegalDocumentLinks } from "./LegalDocumentLinks";

const meta = {
  title: "Pages/LegalDocuments/LegalDocumentLinks",
  component: LegalDocumentLinks,
} satisfies Meta<typeof LegalDocumentLinks>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
