import type { Meta, StoryObj } from "@storybook/react-vite";
import { fillLegalDocumentBlanks } from "../../domain/fillLegalDocumentBlanks";
import { legalDocumentBlocks } from "../../domain/legalDocumentTexts";
import { LegalDocumentView } from "./LegalDocumentView";

const meta = {
  title: "Pages/LegalDocuments/LegalDocumentView",
  component: LegalDocumentView,
} satisfies Meta<typeof LegalDocumentView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: { kind: "loading" } } };
export const Unavailable: Story = { args: { state: { kind: "unavailable" } } };
export const TermsOfService: Story = {
  args: {
    state: {
      kind: "ready",
      blocks: fillLegalDocumentBlanks(
        legalDocumentBlocks.termsOfService,
        "2027年1月5日",
      ),
    },
  },
};
export const CommercialTransactionDisclosure: Story = {
  args: {
    state: {
      kind: "ready",
      blocks: fillLegalDocumentBlanks(
        legalDocumentBlocks.commercialTransactionDisclosure,
        "2027年1月5日",
      ),
    },
  },
};
