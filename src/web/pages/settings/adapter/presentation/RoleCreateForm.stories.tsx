import type { Meta, StoryObj } from "@storybook/react-vite";
import { RoleCreateForm } from "./RoleCreateForm";

const meta = {
  title: "Pages/SettingsRoleNew/RoleCreateForm",
  component: RoleCreateForm,
} satisfies Meta<typeof RoleCreateForm>;
export default meta;
type Story = StoryObj<typeof meta>;

const rows = [
  {
    code: "requests.create-and-view",
    label: "依頼の作成と閲覧",
    kind: "dataSource" as const,
    checked: true,
    scopeValue: "all",
  },
  {
    code: "request-results.view",
    label: "依頼結果の閲覧",
    kind: "dataSource" as const,
    checked: true,
    scopeValue: "all",
  },
  {
    code: "data-sources.manage",
    label: "データ源の管理",
    kind: "dataSource" as const,
    checked: false,
    scopeValue: "all",
  },
  {
    code: "rules-and-terms.manage",
    label: "ルールと用語の管理",
    kind: "tenant" as const,
    checked: true,
    scopeValue: "all",
  },
  {
    code: "audit-logs.view",
    label: "監査ログの閲覧",
    kind: "tenant" as const,
    checked: false,
    scopeValue: "all",
  },
];

const noop = () => {};

export const Default: Story = {
  args: {
    name: "営業データの担当",
    rows,
    dataSources: [{ id: "source-1", name: "営業の売上表" }],
    specificDataSourceAvailable: true,
    sourcesErrorMessage: null,
    canSave: true,
    onNameChange: noop,
    onCheckedChange: noop,
    onScopeChange: noop,
    onSave: noop,
    onCancel: noop,
  },
};

export const SourcesUnavailable: Story = {
  args: {
    ...Default.args,
    dataSources: [],
    specificDataSourceAvailable: false,
    sourcesErrorMessage:
      "データ源の一覧を取得できませんでした。データ源の権限を含むロールは、一覧を取得できるまで保存できません",
    canSave: false,
  },
};
