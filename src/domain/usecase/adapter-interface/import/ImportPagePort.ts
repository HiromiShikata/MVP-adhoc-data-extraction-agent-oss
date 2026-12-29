export interface ImportPagePort {
  fetchPage(url: string, tenantId: string): Promise<string>;
}
