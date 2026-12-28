export interface ImportPagePort {
  fetchPage(url: string): Promise<string>;
}
