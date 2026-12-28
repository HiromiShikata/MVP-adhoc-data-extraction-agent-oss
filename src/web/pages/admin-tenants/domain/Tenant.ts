export type Tenant = {
  id: string;
  name: string;
  suspended: boolean;
  ownerCount?: number;
  userCount?: number;
  dataSourceCount?: number;
  createdAt?: string;
};
