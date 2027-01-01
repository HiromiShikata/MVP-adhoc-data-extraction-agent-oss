import type { Meta, StoryObj } from "@storybook/react-vite";
import { TenantExportView } from "./TenantExport";

const meta = { component: TenantExportView } satisfies Meta<
  typeof TenantExportView
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    exports: [
      {
        id: "export-2",
        status: "completed",
        createdAt: "2026-12-27T10:20:00.000Z",
        expiresAt: "2027-03-27T10:20:00.000Z",
      },
      {
        id: "export-1",
        status: "creating",
        createdAt: "2026-12-20T15:02:00.000Z",
        expiresAt: "2027-03-20T15:02:00.000Z",
      },
    ],
  },
};
export const Empty: Story = { args: { exports: [] } };
export const ErrorState: Story = {
  args: { exports: [], error: "エクスポート一覧を読み込めませんでした。" },
};
